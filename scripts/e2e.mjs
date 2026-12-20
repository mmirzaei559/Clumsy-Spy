import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { WORDS, WORDS_BY_LEVEL } from '../src/words.js';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const SHOTS_DIR = process.env.SHOTS_DIR || '';
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const fa = (value) => String(value).replace(/\d/g, (digit) => FA_DIGITS[Number(digit)]);
const norm = (value) => String(value).replace(/\s+/g, ' ').trim();
const sleep = (page, ms = 30) => page.waitForTimeout(ms);

const chromeCandidates = [
  process.env.CHROME_PATH,
  process.env.BROWSER_PATH,
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
  process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) throw new Error('Chrome or Edge is required for E2E checks');
if (!existsSync(new URL('../node_modules/playwright-core', import.meta.url))) {
  throw new Error('Run npm install in the project root before E2E checks');
}

let browser;
let passed = 0;

function pass(label) {
  passed += 1;
  console.log(`✓ ${label}`);
}

async function shot(page, name) {
  if (!SHOTS_DIR) return;
  await page.waitForTimeout(430);
  await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`) });
}

async function createApp({ viewport = { width: 390, height: 844 }, colorScheme = 'dark', deviceScaleFactor = 2, preload = null } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
    locale: 'fa-IR',
    colorScheme,
  });

  if (preload) {
    await context.addInitScript((payload) => {
      try {
        if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
        if (payload.memory) localStorage.setItem('jasoos.memory.v1', JSON.stringify(payload.memory));
        if (payload.settings) localStorage.setItem('jasoos.settings.v1', JSON.stringify(payload.settings));
        if (payload.theme) localStorage.setItem('jasoos.theme.v1', payload.theme);
      } catch {
      }
    }, preload);
  }

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.clock.install({ time: new Date('2026-12-18T10:00:00') });
  return { context, page, errors };
}

async function advanceSplash(page) {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
  await page.locator('#splash').waitFor({ state: 'visible' });
  assert.notEqual(
    await page.locator('.bg-stage .sticker').first().evaluate((el) => getComputedStyle(el).display),
    'none',
    'background emojis must be visible during splash',
  );
  await page.clock.fastForward(2900);
  assert.equal(await page.locator('#splash').isVisible(), true, 'splash must still be visible at 2.9 seconds');
  assert.equal(await page.locator('#setup-screen').isVisible(), false, 'setup must stay hidden before 3 seconds');
  await page.clock.fastForward(200);
  await page.clock.fastForward(500);
  await page.locator('#setup-screen').waitFor({ state: 'visible', timeout: 5000 });
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(new Date(now + 500));
  await page.evaluate(() => document.fonts.ready);
  await sleep(page, 40);
}

async function getStored(page) {
  return page.evaluate(() => {
    const parse = (key, fallback) => {
      try {
        return JSON.parse(localStorage.getItem(key)) ?? fallback;
      } catch {
        return fallback;
      }
    };
    return {
      memory: parse('jasoos.memory.v1', null),
      settings: parse('jasoos.settings.v1', null),
      theme: localStorage.getItem('jasoos.theme.v1'),
    };
  });
}

async function wheelInfo(page, key) {
  return page.locator(`.wheel[data-wheel="${key}"]`).evaluate((wheel) => ({
    value: wheel.dataset.value,
    prev: wheel.dataset.prev,
    next: wheel.dataset.next,
    label: wheel.querySelector('.wheel__label').textContent.trim(),
    current: wheel.querySelector('.wheel__row--current').textContent.trim(),
    prevText: wheel.querySelector('.wheel__row--prev').textContent.trim(),
    nextText: wheel.querySelector('.wheel__row--next').textContent.trim(),
    prevPlaceholder: wheel.querySelector('.wheel__row--prev').classList.contains('is-placeholder'),
    nextPlaceholder: wheel.querySelector('.wheel__row--next').classList.contains('is-placeholder'),
  }));
}

async function swipeWheel(page, key, direction) {
  const box = await page.locator(`.wheel[data-wheel="${key}"] .wheel__viewport`).boundingBox();
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  const startY = direction === 'up' ? centerY + 24 : centerY - 24;
  const endY = direction === 'up' ? centerY - 46 : centerY + 46;
  await page.mouse.move(centerX, startY);
  await page.mouse.down();
  await page.mouse.move(centerX, endY, { steps: 8 });
  await page.mouse.up();
  await sleep(page, 50);
}

async function assertWheelRowsFit(page, label) {
  const rows = await page.evaluate(() => [...document.querySelectorAll('.wheel__row')].map((row) => ({
    text: row.textContent.trim(),
    scrollWidth: row.scrollWidth,
    clientWidth: row.clientWidth,
  })));
  const overflowing = rows.filter((row) => row.scrollWidth > row.clientWidth + 1);
  assert.deepEqual(overflowing, [], `${label}: wheel values must not overflow (${JSON.stringify(overflowing)})`);
}

async function assertPageLocked(page, label) {
  const result = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    docScrollHeight: document.documentElement.scrollHeight,
    bodyScrollHeight: document.body.scrollHeight,
    docScrollWidth: document.documentElement.scrollWidth,
  }));
  assert.equal(result.scrollX, 0, `${label}: page must not scroll horizontally`);
  assert.equal(result.scrollY, 0, `${label}: page must not scroll vertically`);
  assert.ok(result.docScrollHeight <= result.height + 1, `${label}: document must fit viewport height (${result.docScrollHeight} > ${result.height})`);
  assert.ok(result.bodyScrollHeight <= result.height + 1, `${label}: body must fit viewport height (${result.bodyScrollHeight} > ${result.height})`);
  assert.ok(result.docScrollWidth <= result.width + 1, `${label}: document must fit viewport width`);
}

async function assertNoHorizontalOverflow(page, label) {
  const result = await page.evaluate(() => {
    const width = window.innerWidth;
    const offenders = [...document.querySelectorAll('button, .word-card, .clue-card, .timer-card, .picker-card, .memory-card, .modal')]
      .filter((element) => {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && (rect.left < -1.5 || rect.right > width + 1.5);
      })
      .map((element) => ({
        tag: element.tagName,
        id: element.id,
        cls: element.className,
        rect: element.getBoundingClientRect().toJSON(),
      }));
    return { width, scrollWidth: document.documentElement.scrollWidth, offenders };
  });
  assert.ok(result.scrollWidth <= result.width + 1, `${label}: horizontal page overflow (${result.scrollWidth} > ${result.width})`);
  assert.deepEqual(result.offenders, [], `${label}: elements out of viewport (${JSON.stringify(result.offenders)})`);
}

async function runMainFlow() {
  const { context, page, errors } = await createApp();
  await advanceSplash(page);
  assert.equal(
    await page.locator('.bg-stage .sticker').first().evaluate((el) => getComputedStyle(el).display),
    'none',
    'background emojis must be hidden after splash',
  );
  await shot(page, 'setup-dark');

  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '0');
  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۱');
  assert.ok(norm(await page.locator('#memory-used').textContent()).includes('۰ از ۱۰۰۰ کلمه استفاده شده'));
  assert.ok(norm(await page.locator('#memory-remaining').textContent()).includes('۱۰۰۰ کلمه باقی مانده'));
  const initialChips = (await page.locator('#memory-levels .level-chip').allInnerTexts()).map(norm);
  assert.deepEqual(initialChips, ['مبتدی ۳۳۴ باقی‌مانده', 'نیمه‌حرفه‌ای ۳۳۳ باقی‌مانده', 'حرفه‌ای ۳۳۳ باقی‌مانده']);

  const wheelX = await page.evaluate(() => Object.fromEntries(
    ['players', 'spies', 'level', 'minutes'].map((key) => [key, document.querySelector(`.wheel[data-wheel="${key}"]`).getBoundingClientRect().x]),
  ));
  assert.ok(wheelX.players > wheelX.spies && wheelX.spies > wheelX.level && wheelX.level > wheelX.minutes,
    'wheel order from right to left must be players, spies, level, minutes');

  assert.deepEqual(await wheelInfo(page, 'players'), {
    value: '5', prev: '4', next: '6', label: 'بازیکن', current: '۵', prevText: '۴', nextText: '۶',
    prevPlaceholder: false, nextPlaceholder: false,
  });
  assert.deepEqual(await wheelInfo(page, 'spies'), {
    value: '1', prev: '2', next: '2', label: 'جاسوس', current: '۱', prevText: '۲', nextText: '۲',
    prevPlaceholder: false, nextPlaceholder: false,
  });
  assert.deepEqual(await wheelInfo(page, 'level'), {
    value: 'intermediate', prev: 'beginner', next: 'expert', label: 'سطح کلمات',
    current: 'نیمه‌حرفه‌ای', prevText: 'مبتدی', nextText: 'حرفه‌ای',
    prevPlaceholder: false, nextPlaceholder: false,
  });
  assert.deepEqual(await wheelInfo(page, 'minutes'), {
    value: '5', prev: '4', next: '6', label: 'دقیقه', current: '۵', prevText: '۴', nextText: '۶',
    prevPlaceholder: false, nextPlaceholder: false,
  });
  const initialSummary = norm(await page.locator('#live-summary').textContent());
  assert.ok(initialSummary.includes('۵ بازیکن') && initialSummary.includes('۱ جاسوس')
    && initialSummary.includes('سطح نیمه‌حرفه‌ای') && initialSummary.includes('۵ دقیقه'));
  await assertWheelRowsFit(page, 'initial setup');
  await assertNoHorizontalOverflow(page, 'initial setup');

  await page.locator('#theme-toggle').click();
  await sleep(page, 80);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal((await getStored(page)).theme, 'light');
  await shot(page, 'setup-light');
  await page.locator('#theme-toggle').click();
  await sleep(page, 80);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');

  await swipeWheel(page, 'players', 'up');
  assert.equal((await wheelInfo(page, 'players')).value, '6');
  assert.equal((await getStored(page)).settings.players, 6);
  await swipeWheel(page, 'players', 'down');
  assert.equal((await wheelInfo(page, 'players')).value, '5');

  await swipeWheel(page, 'spies', 'up');
  assert.equal((await wheelInfo(page, 'spies')).value, '2');
  assert.ok(norm(await page.locator('#live-summary').textContent()).includes('۲ جاسوس'));

  await swipeWheel(page, 'players', 'down');
  assert.equal((await wheelInfo(page, 'players')).value, '4');
  const clampedSpies = await wheelInfo(page, 'spies');
  assert.equal(clampedSpies.value, '1', 'spies must clamp when player count drops');
  assert.equal(clampedSpies.prevPlaceholder, true);
  assert.equal(clampedSpies.nextPlaceholder, true);
  assert.ok(norm(await page.locator('#live-summary').textContent()).includes('۴ بازیکن'));
  assert.ok(norm(await page.locator('#live-summary').textContent()).includes('۱ جاسوس'));
  assert.deepEqual((await getStored(page)).settings, { players: 4, spies: 1, level: 'intermediate', minutes: 5, showTopic: false });

  await page.locator('.wheel[data-wheel="players"] .wheel__row--prev').click();
  await sleep(page, 40);
  assert.equal((await wheelInfo(page, 'players')).value, '3');

  await page.locator('.wheel[data-wheel="players"]').focus();
  await page.keyboard.press('End');
  assert.equal((await wheelInfo(page, 'players')).value, '20');
  assert.equal((await wheelInfo(page, 'spies')).nextText, '۲');
  await page.keyboard.press('Home');
  assert.equal((await wheelInfo(page, 'players')).value, '3');
  await page.keyboard.press('ArrowDown');
  assert.equal((await wheelInfo(page, 'players')).value, '20', 'wheel wraps from minimum to maximum');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  assert.equal((await wheelInfo(page, 'players')).value, '5');

  await page.locator('.wheel[data-wheel="level"] .wheel__row--next').click();
  await sleep(page, 40);
  assert.equal((await wheelInfo(page, 'level')).value, 'expert');
  await page.locator('.wheel[data-wheel="level"] .wheel__row--next').click();
  await sleep(page, 40);
  assert.equal((await wheelInfo(page, 'level')).value, 'beginner');
  await page.locator('.wheel[data-wheel="level"]').focus();
  await page.keyboard.press('ArrowDown');
  assert.equal((await wheelInfo(page, 'level')).value, 'expert');
  await page.keyboard.press('ArrowDown');
  assert.equal((await wheelInfo(page, 'level')).value, 'intermediate');
  assert.ok(norm(await page.locator('#live-summary').textContent()).includes('سطح نیمه‌حرفه‌ای'));
  assert.ok((await page.locator('#memory-levels .level-chip.is-active').innerText()).includes('نیمه‌حرفه‌ای'));

  await swipeWheel(page, 'minutes', 'up');
  assert.equal((await wheelInfo(page, 'minutes')).value, '6');
  await page.locator('.wheel[data-wheel="minutes"] .wheel__row--prev').click();
  await sleep(page, 40);
  assert.equal((await wheelInfo(page, 'minutes')).value, '5');
  await page.locator('.wheel[data-wheel="minutes"]').focus();
  await page.keyboard.press('Home');
  assert.equal((await wheelInfo(page, 'minutes')).value, '1');
  assert.ok(norm(await page.locator('#live-summary').textContent()).includes('۱ دقیقه'));
  await page.keyboard.press('End');
  assert.equal((await wheelInfo(page, 'minutes')).value, '20');
  await page.keyboard.press('Home');
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowUp');
  assert.equal((await wheelInfo(page, 'minutes')).value, '5');
  await assertWheelRowsFit(page, 'adjusted setup');
  assert.deepEqual((await getStored(page)).settings, { players: 5, spies: 1, level: 'intermediate', minutes: 5, showTopic: false });

  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  await sleep(page, 60);
  await shot(page, 'game-handoff-dark');
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۵:۰۰');
  assert.equal(await page.locator('#timer-state').getAttribute('data-state'), 'waiting');
  assert.equal(norm(await page.locator('#timer-state').textContent()), 'در انتظار شروع');
  assert.equal(await page.locator('#stop-button').isDisabled(), true, 'stop must be disabled before timer starts');
  assert.equal(await page.locator('#reset-button-bottom').count(), 0, 'bottom reset button must be removed');
  assert.equal(norm(await page.locator('#game-cycle').textContent()), 'دوره ۱');
  assert.equal(norm(await page.locator('#game-title').textContent()), 'گوشی دست بازیکن ۱ است');
  assert.equal(norm(await page.locator('.word-card__cta').textContent()), 'مشاهده کلمه');
  assert.ok(norm(await page.locator('.word-card__chip').innerText()).includes('۵ ثانیه نمایش'));
  assert.equal(await page.locator('#next-player-button').isDisabled(), true);

  const eyebrowStyle = await page.evaluate(() => {
    const eyebrow = document.querySelector('.turn-eyebrow');
    const numbers = [...eyebrow.querySelectorAll('b')];
    return {
      fontSize: getComputedStyle(eyebrow).fontSize,
      fontWeight: getComputedStyle(eyebrow).fontWeight,
      numberColor: numbers.length ? getComputedStyle(numbers[0]).color : null,
      text: eyebrow.textContent.replace(/\s+/g, ' ').trim(),
    };
  });
  assert.equal(eyebrowStyle.fontSize, '14px');
  assert.ok(Number(eyebrowStyle.fontWeight) >= 700, `player badge must be bold (${eyebrowStyle.fontWeight})`);
  assert.equal(eyebrowStyle.numberColor, 'rgb(45, 212, 191)', 'player numbers must use mallard green in dark theme');
  assert.ok(eyebrowStyle.text.includes('نفر ۱ از ۵'));

  let stored = await getStored(page);
  assert.equal(stored.memory.used.length, 1, 'starting a round must reserve exactly one word');
  const firstReservedId = stored.memory.used[0];
  assert.equal(WORDS_BY_LEVEL.intermediate.some((entry) => entry.id === firstReservedId), true);
  await assertNoHorizontalOverflow(page, 'game handoff');

  await page.clock.fastForward(12000);
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۵:۰۰', 'timer must not tick before discussion starts');
  assert.equal(await page.locator('#timer-state').getAttribute('data-state'), 'waiting');

  const readRoleAndStyle = async () => {
    await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
    await sleep(page, 30);
    const role = (await page.locator('.word-text').textContent()).trim();
    const style = await page.evaluate(() => {
      const wordEl = document.querySelector('.word-text');
      const cardEl = document.querySelector('.word-card--reveal');
      const wordRect = wordEl.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();
      return {
        fontSize: getComputedStyle(wordEl).fontSize,
        color: getComputedStyle(wordEl).color,
        background: getComputedStyle(cardEl).backgroundColor,
        className: wordEl.className,
        dx: Math.abs((wordRect.left + wordRect.width / 2) - (cardRect.left + cardRect.width / 2)),
        dy: Math.abs((wordRect.top + wordRect.height / 2) - (cardRect.top + cardRect.height / 2)),
      };
    });
    assert.equal(style.color, 'rgb(255, 255, 255)');
    assert.equal(style.background, 'rgb(0, 0, 0)');
    assert.ok(style.dx <= 2, `word must be horizontally centered (${style.dx})`);
    assert.ok(style.dy <= 5, `word must be vertically centered (${style.dy})`);
    if (role === 'جاسوس') {
      assert.equal(style.fontSize, '15px');
      assert.ok(style.className.includes('word-text--spy'));
    } else {
      assert.equal(style.fontSize, '29px');
      assert.equal(style.className.includes('word-text--spy'), false);
    }
    return role;
  };

  const roles = [];
  for (let player = 1; player <= 5; player += 1) {
    assert.equal(norm(await page.locator('#game-title').textContent()), `گوشی دست بازیکن ${fa(player)} است`);
    assert.equal(await page.locator('#next-player-button').isDisabled(), true);
    assert.equal(await page.locator('#stop-button').isDisabled(), true);

    await page.locator('#word-card').click();
    const role = await readRoleAndStyle();
    roles.push(role);
    assert.equal(await page.locator('#next-player-button').isDisabled(), true);
    assert.equal(norm(await page.locator('#reveal-count').textContent()), '۵ ثانیه');
    if (player === 1) await shot(page, 'game-reveal');

    if (player === 1) {
      await page.clock.fastForward(2500);
      assert.equal(norm(await page.locator('#reveal-count').textContent()), '۳ ثانیه');
      assert.equal(await page.locator('#next-player-button').isDisabled(), true);
      await page.clock.fastForward(2600);
    } else {
      await page.clock.fastForward(5100);
    }

    await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.word-text').count(), 0, 'word must be removed after 5 seconds');
    assert.equal(await page.locator('#word-card').evaluate((el) => el.tagName), 'BUTTON');
    assert.ok((await page.locator('#word-card').getAttribute('class')).includes('word-card--retappable'));
    assert.ok(norm(await page.locator('#word-card .word-card__hint').innerText()).includes('روی کارت بزن'));
    assert.equal(await page.locator('#next-player-button').isDisabled(), false);
    assert.equal(norm(await page.locator('#next-player-button').innerText()), player === 5 ? 'شروع بازی' : 'کلمه رو دیدم برو نفر بعدی');
    if (player === 1) await shot(page, 'game-hidden');
    assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۵:۰۰', 'timer must stay still during reveals');

    if (player === 1) {
      for (let extraView = 0; extraView < 3; extraView += 1) {
        await page.locator('#word-card').click();
        const againRole = await readRoleAndStyle();
        assert.equal(againRole, role, 're-viewing must show the same role');
        assert.equal(norm(await page.locator('#reveal-count').textContent()), '۵ ثانیه');
        assert.equal(await page.locator('#next-player-button').isDisabled(), true);
        await page.clock.fastForward(5100);
        await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
        assert.equal(await page.locator('.word-text').count(), 0);
      }
    }

    await page.locator('#next-player-button').click();
    await sleep(page, 40);
  }

  await page.locator('.clue-card').waitFor({ state: 'visible' });
  assert.equal(norm(await page.locator('#game-title').textContent()), 'حرف بزنید، حدس بزنید!');
  assert.equal(await page.locator('#reset-button-bottom').count(), 0);
  assert.equal(roles.filter((role) => role === 'جاسوس').length, 1, 'exactly one spy must be chosen');
  assert.equal(roles.filter((role) => role !== 'جاسوس').every((role) => role === roles.find((item) => item !== 'جاسوس')), true);

  assert.equal(await page.locator('#timer-state').getAttribute('data-state'), 'running');
  assert.equal(norm(await page.locator('#timer-state').textContent()), 'در حال اجرا');
  assert.equal(await page.locator('#stop-button').isDisabled(), false, 'stop must activate after شروع بازی');
  assert.ok(norm(await page.locator('#stop-button').innerText()).includes('استاپ'));
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۵:۰۰');

  const reportItems = (await page.locator('.report-item').allInnerTexts()).map(norm);
  assert.equal(reportItems.length, 5);
  assert.ok(reportItems[0].includes('بازیکن شماره ۱'));
  assert.ok(reportItems[0].includes('۴ بار کارت بازی را مشاهده کرد'));
  assert.ok(reportItems[0].includes('دکمهٔ «کلمه رو دیدم برو نفر بعدی» را زد'));
  for (let index = 1; index < 4; index += 1) {
    assert.ok(reportItems[index].includes(`بازیکن شماره ${fa(index + 1)}`));
    assert.ok(reportItems[index].includes('۱ بار کارت بازی را مشاهده کرد'));
    assert.ok(reportItems[index].includes('دکمهٔ «کلمه رو دیدم برو نفر بعدی» را زد'));
  }
  assert.ok(reportItems[4].includes('بازیکن شماره ۵'));
  assert.ok(reportItems[4].includes('۱ بار کارت بازی را مشاهده کرد'));
  assert.ok(reportItems[4].includes('دکمهٔ «شروع بازی» را زد'));
  assert.ok(norm(await page.locator('.report-card').innerText()).includes('۵ بازیکن • ۸ بار مشاهده کارت'));

  await page.clock.fastForward(1100);
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۴:۵۹');
  await page.locator('#stop-button').click();
  await sleep(page, 30);
  assert.equal(await page.locator('#timer-state').getAttribute('data-state'), 'paused');
  assert.equal(norm(await page.locator('#timer-state').textContent()), 'متوقف شده');
  assert.ok(norm(await page.locator('#stop-button').innerText()).includes('ادامه'));
  await page.clock.fastForward(15000);
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۴:۵۹', 'paused timer must not tick');
  await page.locator('#stop-button').click();
  await sleep(page, 30);
  assert.equal(await page.locator('#timer-state').getAttribute('data-state'), 'running');
  assert.equal(norm(await page.locator('#timer-state').textContent()), 'در حال اجرا');
  assert.ok(norm(await page.locator('#stop-button').innerText()).includes('استاپ'));
  await page.clock.fastForward(1000);
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۴:۵۸');

  await page.locator('.clue-card').waitFor({ state: 'visible' });
  assert.equal(norm(await page.locator('#game-title').textContent()), 'حرف بزنید، حدس بزنید!');
  assert.equal(roles.filter((role) => role === 'جاسوس').length, 1, 'exactly one spy must be chosen');
  const secretWord = roles.find((role) => role !== 'جاسوس');
  assert.ok(secretWord);
  assert.equal(roles.filter((role) => role !== 'جاسوس').every((role) => role === secretWord), true);
  assert.equal(await page.locator('.clue-dot').count(), 3);
  assert.ok(norm(await page.locator('.clue-badge').innerText()).includes('۳ سوال کمک'));
  assert.equal(norm(await page.locator('.clue-counter').textContent()), 'سوال ۱ از ۳');
  assert.equal(await page.locator('#prev-clue').isDisabled(), true);
  assert.equal(await page.locator('#next-clue').isDisabled(), false);

  const clues = [norm(await page.locator('#clue-text').innerText()).replace(/[«»]/g, '')];
  for (let index = 1; index < 3; index += 1) {
    await page.locator('#next-clue').click();
    await sleep(page, 25);
    assert.equal(norm(await page.locator('.clue-counter').textContent()), `سوال ${fa(index + 1)} از ۳`);
    const activeDot = await page.locator('.clue-dot').evaluateAll((dots) => dots.findIndex((dot) => dot.classList.contains('is-active')));
    assert.equal(activeDot, index);
    assert.equal(await page.locator('#prev-clue').isDisabled(), false);
    if (index === 1) await shot(page, 'game-discussion-dark');
    clues.push(norm(await page.locator('#clue-text').innerText()).replace(/[«»]/g, ''));
    if (index < 2) {
      assert.equal(await page.locator('#next-clue').isDisabled(), false);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'next-clue');
    } else {
      assert.equal(await page.locator('#next-clue').isDisabled(), true);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'prev-clue');
    }
  }
  assert.equal(new Set(clues).size, 3);
  assert.equal(clues.every((clue) => clue.includes(' یا ') && /[؟?]$/.test(clue)), true);
  assert.equal(clues.some((clue) => clue.includes(secretWord)), false, 'clues must not mention the secret word');
  await page.locator('#prev-clue').click();
  await sleep(page, 25);
  assert.equal(norm(await page.locator('.clue-counter').textContent()), 'سوال ۲ از ۳');
  assert.equal(await page.locator('#next-clue').isDisabled(), false);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'prev-clue');

  await page.locator('#theme-toggle').click();
  await sleep(page, 80);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await shot(page, 'game-discussion-light');
  await page.locator('#theme-toggle').click();
  await sleep(page, 80);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');

  const remainingNow = Number(await page.locator('#timer-progress').getAttribute('aria-valuenow'));
  assert.ok(remainingNow > 0, 'timer should still be running in discussion');
  await page.clock.fastForward(remainingNow * 1000 + 300);
  await sleep(page, 40);
  assert.equal(norm(await page.locator('#timer-digits').textContent()), '۰۰:۰۰');
  assert.equal(await page.locator('#timer-state').getAttribute('data-state'), 'ended');
  assert.equal(norm(await page.locator('#timer-state').textContent()), 'زمان تمام شد');
  assert.equal(await page.locator('#stop-button').isDisabled(), true);
  assert.ok((await page.locator('#timer-card').getAttribute('class')).includes('is-ended'));
  assert.equal(await page.locator('#timeup-banner').isVisible(), true);
  assert.ok(norm(await page.locator('#timeup-banner').innerText()).includes('وقت مسابقه به پایان رسید'));
  await page.locator('#timeup-banner-close').click();
  await sleep(page, 30);
  assert.equal(await page.locator('#timeup-banner').isVisible(), false);

  await page.locator('#reset-button-top').click();
  await page.locator('.modal').waitFor({ state: 'visible' });
  assert.equal(norm(await page.locator('#reset-dialog-title').textContent()), 'آیا مطمئن هستید؟');
  assert.ok(norm(await page.locator('#dialog-confirm').innerText()).includes('بله'));
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'dialog-cancel');
  assert.equal(await page.locator('#app').getAttribute('inert'), '');
  await shot(page, 'reset-dialog');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'dialog-confirm');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'dialog-cancel');
  await page.keyboard.press('Escape');
  await sleep(page, 40);
  assert.equal(await page.locator('.modal').count(), 0);
  assert.equal(await page.locator('#game-screen').isVisible(), true);
  assert.equal(await page.locator('#app').getAttribute('inert'), null);
  assert.equal(await page.locator('#theme-toggle').isDisabled(), false);

  await page.locator('#reset-button-top').click();
  await page.locator('.modal').waitFor({ state: 'visible' });
  await page.locator('#dialog-cancel').click();
  await sleep(page, 40);
  assert.equal(await page.locator('.modal').count(), 0);
  assert.equal(await page.locator('#game-screen').isVisible(), true);

  await page.locator('#reset-button-top').click();
  await page.locator('#dialog-confirm').click();
  await sleep(page, 80);
  assert.equal(await page.locator('#setup-screen').isVisible(), true);
  assert.equal(await page.locator('#game-screen').isVisible(), false);
  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '1');
  assert.ok(norm(await page.locator('#memory-used').innerText()).includes('۱ از ۱۰۰۰ کلمه استفاده شده'));
  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۲');
  assert.equal(norm(await page.locator('#game-cycle').textContent()), 'دوره ۲');
  const afterResetChips = (await page.locator('#memory-levels .level-chip').allInnerTexts()).map(norm);
  assert.ok(norm(await page.locator('.toast').innerText()).includes('بازی ریست شد'));
  stored = await getStored(page);
  assert.equal(stored.memory.used.length, 1);
  assert.equal(stored.memory.used[0], firstReservedId);
  await page.clock.fastForward(5000);

  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  stored = await getStored(page);
  assert.equal(stored.memory.used.length, 2);
  assert.equal(new Set(stored.memory.used).size, 2);
  await page.locator('#reset-button-top').click();
  await page.locator('#dialog-confirm').click();
  await sleep(page, 80);
  assert.equal(await page.locator('#setup-screen').isVisible(), true);
  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۳');
  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '2');
  stored = await getStored(page);
  assert.equal(stored.memory.used.length, 2, 'resetting before reveal must still keep the word reserved');
  assert.equal(await page.evaluate(() => document.querySelector('#memory-bar').style.width), '0.2%');
  assert.deepEqual(errors, []);

  await page.close();
  const reopened = await context.newPage();
  reopened.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  reopened.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await reopened.clock.install({ time: new Date('2026-12-18T11:00:00') });
  await advanceSplash(reopened);
  assert.equal(norm(await reopened.locator('#memory-cycle').textContent()), 'دوره ۱', 'round counter must reset when the app is reopened');
  assert.equal(await reopened.locator('#memory-progress').getAttribute('aria-valuenow'), '2');
  const reopenedChips = (await reopened.locator('#memory-levels .level-chip').allInnerTexts()).map(norm);
  assert.deepEqual(reopenedChips, ['مبتدی ۳۳۴ باقی‌مانده', 'نیمه‌حرفه‌ای ۳۳۱ باقی‌مانده', 'حرفه‌ای ۳۳۳ باقی‌مانده']);
  await reopened.locator('#start-button').click();
  await reopened.locator('#game-screen').waitFor({ state: 'visible' });
  const reopenedStored = await getStored(reopened);
  assert.equal(reopenedStored.memory.used.length, 3);
  assert.equal(new Set(reopenedStored.memory.used).size, 3, 'reopening the app must not repeat seen words');
  assert.deepEqual(errors, []);

  await context.close();
  pass('splash 3s، چهار ستون چرخشی، تم، تایمر پس از شروع بازی، نمایش ۵ ثانیه‌ای با مشاهدهٔ دوباره، گزارش بازی، ۳ سوال، دیالوگ ریست و حافظه پس از بستن/باز کردن');
}

async function runChangeWordFlow() {
  const { context, page, errors } = await createApp({
    preload: {
      settings: { players: 3, spies: 1, level: 'intermediate', minutes: 5 },
    },
  });
  await advanceSplash(page);

  let sawSpyFirst = false;
  let foundNonSpyFirst = false;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    await page.locator('#start-button').click();
    await page.locator('#game-screen').waitFor({ state: 'visible' });
    await sleep(page, 40);
    if (await page.locator('#change-word-button').count()) {
      foundNonSpyFirst = true;
      break;
    }
    sawSpyFirst = true;
    assert.equal(await page.locator('#change-word-button').count(), 0, 'spy first player must not see change-word button');
    await page.locator('#word-card').click();
    await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
    assert.equal((await page.locator('.word-text').textContent()).trim(), 'جاسوس');
    assert.equal(await page.locator('#change-word-button').count(), 0);
    await page.clock.fastForward(5200);
    await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#change-word-button').count(), 0);
    await page.locator('#reset-button-top').click();
    await page.locator('#dialog-confirm').click();
    await sleep(page, 80);
  }
  assert.equal(foundNonSpyFirst, true, 'first player must be non-spy in one of the rounds');
  assert.equal(sawSpyFirst || foundNonSpyFirst, true);

  assert.equal(norm(await page.locator('#change-word-button').innerText()), 'کلمه خوب نیست عوض می کنم');
  assert.equal(await page.locator('#change-word-button').isDisabled(), false);
  const storedAfterStart = await getStored(page);
  const usedBeforeChange = [...storedAfterStart.memory.used];
  const skippedWord = WORDS.find((entry) => entry.id === usedBeforeChange[usedBeforeChange.length - 1]).word;

  await page.locator('#change-word-button').click();
  await sleep(page, 40);
  assert.equal(norm(await page.locator('#game-title').textContent()), 'گوشی دست بازیکن ۱ است');
  const storedAfterChange = await getStored(page);
  assert.equal(storedAfterChange.memory.used.length, usedBeforeChange.length + 1);
  assert.equal(new Set(storedAfterChange.memory.used).size, storedAfterChange.memory.used.length);
  assert.notEqual(storedAfterChange.memory.used[usedBeforeChange.length - 1], storedAfterChange.memory.used[usedBeforeChange.length]);
  assert.equal(await page.locator('#change-word-button').count(), 1, 'non-spy first player keeps change-word button after word change');

  const roles = [];
  for (let player = 1; player <= 3; player += 1) {
    const changeCount = await page.locator('#change-word-button').count();
    assert.equal(changeCount, player === 1 ? 1 : 0, `change-word button visibility for player ${player}`);
    await page.locator('#word-card').click();
    await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#change-word-button').count(), player === 1 ? 1 : 0);
    roles.push((await page.locator('.word-text').textContent()).trim());
    await page.clock.fastForward(5200);
    await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#change-word-button').count(), player === 1 ? 1 : 0);
    await page.locator('#next-player-button').click();
    await sleep(page, 30);
  }

  await page.locator('.clue-card').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#change-word-button').count(), 0);
  const reportItems = (await page.locator('.report-item').allInnerTexts()).map(norm);
  assert.equal(reportItems.length, 4);
  assert.ok(reportItems[0].includes('بازیکن شماره ۱'));
  assert.ok(reportItems[0].includes(`کلمهٔ «${skippedWord}»`));
  assert.ok(reportItems[0].includes('اسکیپ'));
  assert.ok(norm(await page.locator('.report-card').innerText()).includes('۳ بازیکن'));
  assert.equal(roles.filter((role) => role === 'جاسوس').length, 1);
  assert.equal(roles.filter((role) => role !== 'جاسوس').every((role) => role !== skippedWord), true);
  assert.deepEqual(errors, []);

  await context.close();
  pass('تعویض کلمهٔ بازیکن ۱ فقط وقتی جاسوس نیست، حذف کلمهٔ قبلی و ثبت آن به‌عنوان اسکیپ‌شده در گزارش');
}

async function runCycleBoundaryFlow() {
  const cookieEntry = WORDS.find((entry) => entry.word === 'کلوچه سنتی');
  assert.ok(cookieEntry);
  const allExceptCookie = WORDS.filter((entry) => entry.id !== cookieEntry.id).map((entry) => entry.id);
  const { context, page, errors } = await createApp({
    preload: {
      memory: { cycle: 1, used: allExceptCookie },
      settings: { players: 3, spies: 1, level: 'beginner', minutes: 5 },
    },
  });
  await advanceSplash(page);

  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '999');
  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۱');
  assert.ok(norm(await page.locator('#memory-remaining').textContent()).includes('۱ کلمه باقی مانده'));
  const chipsAt999 = (await page.locator('#memory-levels .level-chip').allInnerTexts()).map(norm);
  assert.deepEqual(chipsAt999, ['مبتدی ۱ باقی‌مانده', 'نیمه‌حرفه‌ای تمام شد', 'حرفه‌ای تمام شد']);
  assert.equal(await page.locator('#level-warning').isVisible(), false);
  assert.equal((await wheelInfo(page, 'players')).value, '3');
  assert.equal((await wheelInfo(page, 'spies')).value, '1');
  assert.equal((await wheelInfo(page, 'level')).value, 'beginner');
  await assertWheelRowsFit(page, 'setup at 999 words');
  await shot(page, 'setup-999');

  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  assert.equal(norm(await page.locator('#game-cycle').textContent()), 'دوره ۱');
  await sleep(page, 40);

  const roles = [];
  for (let player = 1; player <= 3; player += 1) {
    await page.locator('#word-card').click();
    await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
    roles.push((await page.locator('.word-text').textContent()).trim());
    await page.clock.fastForward(5200);
    await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
    await page.locator('#next-player-button').click();
    await sleep(page, 30);
  }

  await page.locator('.clue-card').waitFor({ state: 'visible' });
  assert.equal(roles.filter((role) => role === 'جاسوس').length, 1);
  assert.equal(roles.filter((role) => role !== 'جاسوس').every((role) => role === 'کلوچه سنتی'), true);
  assert.equal(norm(await page.locator('#clue-text').innerText()).replace(/[«»]/g, ''), 'فرش یا قنادی؟');
  await shot(page, 'discussion-cookie');
  let stored = await getStored(page);
  assert.equal(stored.memory.used.length, 1000);
  assert.equal(new Set(stored.memory.used).size, 1000);

  await page.locator('#reset-button-top').click();
  await page.locator('#dialog-confirm').click();
  await sleep(page, 80);
  assert.equal(await page.locator('#setup-screen').isVisible(), true);
  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '1000');
  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۲');
  assert.equal(norm(await page.locator('#memory-remaining').textContent()), 'همهٔ کلمات استفاده شدند');
  assert.ok(norm(await page.locator('#memory-sub').textContent()).includes('همهٔ کلمات استفاده شد'));
  const chipsAt1000 = (await page.locator('#memory-levels .level-chip').allInnerTexts()).map(norm);
  assert.deepEqual(chipsAt1000, ['مبتدی تمام شد', 'نیمه‌حرفه‌ای تمام شد', 'حرفه‌ای تمام شد']);
  assert.equal(await page.locator('#level-warning').isVisible(), true);
  assert.ok(norm(await page.locator('#level-warning').textContent()).includes('همهٔ ۱۰۰۰ کلمه استفاده شده‌اند'));
  stored = await getStored(page);
  assert.equal(stored.memory.used.length, 1000);
  assert.equal(stored.memory.cycle, 1);
  await shot(page, 'setup-1000-complete');

  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  await sleep(page, 50);
  assert.equal(norm(await page.locator('#game-cycle').textContent()), 'دوره ۲');
  const toastText = norm(await page.locator('.toast').innerText());
  assert.ok(toastText.includes('همهٔ ۱۰۰۰ کلمه یک دور کامل شد'));
  assert.ok(toastText.includes('حافظه صفر شد'));
  stored = await getStored(page);
  assert.equal(stored.memory.cycle, 2);
  assert.equal(stored.memory.used.length, 1);
  assert.equal(WORDS_BY_LEVEL.beginner.some((entry) => entry.id === stored.memory.used[0]), true);
  await shot(page, 'game-new-cycle');

  await page.locator('#reset-button-top').click();
  await page.locator('#dialog-confirm').click();
  await sleep(page, 80);
  assert.equal(await page.locator('#setup-screen').isVisible(), true);
  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۳');
  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '1');
  assert.ok(norm(await page.locator('#memory-remaining').textContent()).includes('۹۹۹ کلمه باقی مانده'));
  assert.equal(await page.locator('#level-warning').isVisible(), false);
  assert.deepEqual(errors, []);

  await context.close();
  pass('مرز ۱۰۰۰ کلمه: کلوچه سنتی در جای آخر با سوال‌های مرتبط، توقف در ۱۰۰۰ و شروع خودکار حافظهٔ تازه');
}

async function runFallbackFlow() {
  const allBeginner = WORDS_BY_LEVEL.beginner.map((entry) => entry.id);
  const { context, page, errors } = await createApp({
    preload: {
      memory: { cycle: 2, used: allBeginner },
      settings: { players: 3, spies: 1, level: 'beginner', minutes: 5 },
    },
  });
  await advanceSplash(page);

  assert.equal(norm(await page.locator('#memory-cycle').textContent()), 'دوره ۱');
  assert.equal(await page.locator('#memory-progress').getAttribute('aria-valuenow'), '334');
  assert.ok(norm(await page.locator('#memory-remaining').textContent()).includes('۶۶۶ کلمه باقی مانده'));
  assert.equal(await page.locator('#level-warning').isVisible(), true);
  const warning = norm(await page.locator('#level-warning').textContent());
  assert.ok(warning.includes('کلمات سطح «مبتدی» در حافظه تمام شده‌اند'));
  assert.ok(warning.includes('سطح‌های باقی‌مانده'));
  await shot(page, 'setup-level-exhausted');

  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  await sleep(page, 50);
  const toastText = norm(await page.locator('.toast').innerText());
  assert.ok(toastText.includes('کلمات سطح «مبتدی» تمام شده بود'));
  assert.ok(toastText.includes('این دور از سطح «'));
  const stored = await getStored(page);
  assert.equal(stored.memory.used.length, 335);
  assert.equal(stored.memory.cycle, 2);
  const newest = stored.memory.used[334];
  assert.equal(allBeginner.includes(newest), false, 'fallback must pick from a non-empty level');
  assert.deepEqual(errors, []);

  await context.close();
  pass('تمام‌شدن سطح انتخابی: اخطار در تنظیمات و ادامهٔ خودکار از سطح‌های باقی‌مانده بدون ریست حافظه');
}

async function runLayoutLockFlow() {
  const viewport = { width: 320, height: 568 };
  const { context, page, errors } = await createApp({
    viewport,
    deviceScaleFactor: 1,
    preload: {
      settings: { players: 20, spies: 9, level: 'expert', minutes: 5 },
    },
  });
  await advanceSplash(page);
  await assertPageLocked(page, 'setup 320x568 with 20 players');

  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  await sleep(page, 40);
  await assertPageLocked(page, 'game handoff 320x568');

  for (let player = 1; player <= 20; player += 1) {
    await page.locator('#word-card').click();
    await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
    await page.clock.fastForward(5200);
    await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
    await page.locator('#next-player-button').click();
    await sleep(page, 20);
  }

  await page.locator('.clue-card').waitFor({ state: 'visible' });
  await assertPageLocked(page, 'discussion 320x568 with 20 players');
  assert.equal(await page.locator('.report-item').count(), 20);
  const reportScroll = await page.locator('.report-list').evaluate((list) => ({
    overflowY: getComputedStyle(list).overflowY,
    scrollHeight: list.scrollHeight,
    clientHeight: list.clientHeight,
    pageScrollY: window.scrollY,
  }));
  assert.equal(reportScroll.overflowY, 'auto', 'only report list should own vertical scrolling');
  assert.ok(reportScroll.scrollHeight > reportScroll.clientHeight, 'report list must scroll internally for 20 players');
  assert.equal(reportScroll.pageScrollY, 0);

  await page.evaluate(() => {
    window.__reportNode = document.querySelector('.report-card');
    window.__clueCard = document.querySelector('.clue-card');
  });
  const before = await page.evaluate(() => ({
    clueTop: document.querySelector('.clue-card').getBoundingClientRect().top,
    reportTop: document.querySelector('.report-card').getBoundingClientRect().top,
    reportHeight: document.querySelector('.report-card').getBoundingClientRect().height,
    scrollY: window.scrollY,
  }));
  await page.locator('#next-clue').click();
  await sleep(page, 60);
  const after = await page.evaluate(() => ({
    sameReport: document.querySelector('.report-card') === window.__reportNode,
    sameClueCard: document.querySelector('.clue-card') === window.__clueCard,
    clueTop: document.querySelector('.clue-card').getBoundingClientRect().top,
    reportTop: document.querySelector('.report-card').getBoundingClientRect().top,
    reportHeight: document.querySelector('.report-card').getBoundingClientRect().height,
    scrollY: window.scrollY,
    counter: document.querySelector('.clue-counter').textContent,
  }));
  assert.equal(after.sameReport, true, 'next question must not re-render the report');
  assert.equal(after.sameClueCard, true, 'next question must update the clue card in place');
  assert.equal(after.counter, 'سوال ۲ از ۳');
  assert.equal(after.clueTop, before.clueTop, 'clue card must not jump on next question');
  assert.equal(after.reportTop, before.reportTop, 'report card must not jump on next question');
  assert.equal(after.reportHeight, before.reportHeight, 'report card height must not change on next question');
  assert.equal(after.scrollY, 0, 'clicking next question must not scroll the page');

  const reportScrollTopBefore = await page.locator('.report-list').evaluate((list) => {
    list.scrollTop = 80;
    return list.scrollTop;
  });
  assert.ok(reportScrollTopBefore > 0, 'report list must scroll independently');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.locator('#next-clue').scrollIntoViewIfNeeded();
  await page.locator('#next-clue').click();
  await sleep(page, 40);
  assert.ok(await page.locator('.report-list').evaluate((list) => list.scrollTop) > 0, 'report scroll position must remain on clue change');
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.deepEqual(errors, []);
  await context.close();
  pass('قفل اسکرول صفحه، اسکرول فقط داخل گزارش، و بدون پرش/رندر دوباره هنگام سوال بعدی');
}

async function runResponsiveAndLightFlows() {
  const viewports = [
    { width: 360, height: 640, name: '360x640' },
    { width: 320, height: 568, name: '320x568' },
    { width: 412, height: 915, name: '412x915' },
  ];

  for (const viewport of viewports) {
    const { context, page, errors } = await createApp({ viewport, deviceScaleFactor: 1 });
    await advanceSplash(page);
    await assertNoHorizontalOverflow(page, `setup ${viewport.name}`);
    await assertPageLocked(page, `setup ${viewport.name}`);
    await assertWheelRowsFit(page, `setup ${viewport.name}`);
    await shot(page, `setup-${viewport.name}`);
    const startBox = await page.locator('#start-button').boundingBox();
    assert.ok(startBox && startBox.x >= -1 && startBox.x + startBox.width <= viewport.width + 1);

    await page.locator('#start-button').click();
    await page.locator('#game-screen').waitFor({ state: 'visible' });
    await sleep(page, 50);
    await assertNoHorizontalOverflow(page, `game ${viewport.name}`);
    await assertPageLocked(page, `game ${viewport.name}`);
    await shot(page, `game-${viewport.name}`);

    await page.locator('#word-card').click();
    await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
    await sleep(page, 30);
    const reveal = await page.evaluate(() => {
      const wordEl = document.querySelector('.word-text');
      const cardEl = document.querySelector('.word-card--reveal');
      const wordRect = wordEl.getBoundingClientRect();
      const cardRect = cardEl.getBoundingClientRect();
      return {
        cardLeft: cardRect.left,
        cardRight: cardRect.right,
        wordLeft: wordRect.left,
        wordRight: wordRect.right,
        width: window.innerWidth,
      };
    });
    assert.ok(reveal.cardLeft >= -1 && reveal.cardRight <= reveal.width + 1, `reveal card fits ${viewport.name}`);
    assert.ok(reveal.wordLeft >= reveal.cardLeft && reveal.wordRight <= reveal.cardRight, `word fits card ${viewport.name}`);
    await page.clock.fastForward(5200);
    await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
    await page.locator('#next-player-button').click();
    await sleep(page, 30);
    await assertNoHorizontalOverflow(page, `next player ${viewport.name}`);
    assert.deepEqual(errors, []);
    await context.close();
  }

  const { context, page, errors } = await createApp({ colorScheme: 'light' });
  await advanceSplash(page);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal((await getStored(page)).theme, null, 'first visit should follow system theme without forcing a saved theme');
  await page.locator('#start-button').click();
  await page.locator('#game-screen').waitFor({ state: 'visible' });
  await sleep(page, 60);
  const lightBadge = await page.evaluate(() => {
    const eyebrow = document.querySelector('.turn-eyebrow');
    const number = eyebrow.querySelector('b');
    return {
      fontSize: getComputedStyle(eyebrow).fontSize,
      fontWeight: getComputedStyle(eyebrow).fontWeight,
      numberColor: number ? getComputedStyle(number).color : null,
    };
  });
  assert.equal(lightBadge.fontSize, '14px');
  assert.ok(Number(lightBadge.fontWeight) >= 700);
  assert.equal(lightBadge.numberColor, 'rgb(2, 61, 84)', 'player numbers must use light-theme navy in light theme');
  const lightPalette = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    return {
      bg: styles.getPropertyValue('--bg').trim(),
      accent: styles.getPropertyValue('--accent').trim(),
      text: styles.getPropertyValue('--text').trim(),
      accent2: styles.getPropertyValue('--accent-2').trim(),
    };
  });
  assert.deepEqual(lightPalette, {
    bg: '#F7FAF1',
    accent: '#023D54',
    text: '#023D54',
    accent2: '#9A6735',
  });
  await assertNoHorizontalOverflow(page, 'light game handoff');
  await shot(page, 'game-handoff-light');
  await page.locator('#word-card').click();
  await page.locator('.word-card--reveal').waitFor({ state: 'visible' });
  await sleep(page, 40);
  await shot(page, 'game-reveal-light');
  await page.clock.fastForward(5200);
  await page.locator('.word-card--hidden').waitFor({ state: 'visible' });
  assert.deepEqual(errors, []);
  await context.close();

  pass('چیدمان ۳۲۰ تا ۴۱۲ پیکسل بدون سرریز افقی و تم روشنِ سیستم در تنظیمات و بازی');
}

async function runOfflinePwaFlow() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fa-IR' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.goto(BASE_URL, { waitUntil: 'load' });
  const swState = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return null;
    const registration = await navigator.serviceWorker.ready;
    return {
      active: Boolean(registration.active),
      caches: await caches.keys(),
    };
  });
  assert.ok(swState && swState.active, 'service worker must be active');
  const cacheName = swState.caches.find((name) => name.startsWith('jasoos-web-'));
  assert.ok(cacheName, 'app shell cache must exist');
  const cachedRequests = await page.evaluate(async (name) => {
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  }, cacheName);
  for (const asset of ['/index.html', '/styles/base.css', '/src/app.js', '/src/words.js', '/assets/fonts/Vazirmatn-Variable.woff2']) {
    assert.ok(cachedRequests.includes(asset), `${asset} must be precached`);
  }
  await page.waitForTimeout(900);

  try {
    await context.setOffline(true);
    await page.reload({ waitUntil: 'load', timeout: 10000 });
    assert.equal(await page.title(), 'جاسوس دست و پا چلفتی | بازی کلمه و جاسوس');
    assert.equal(await page.locator('#splash').isVisible(), true);
    assert.equal(await page.locator('#setup-screen').isVisible(), false);
    assert.equal(await page.locator('link[rel="manifest"]').count(), 1);
    assert.equal(await page.evaluate(() => document.querySelectorAll('link[rel="stylesheet"]').length), 3);
  } finally {
    await context.setOffline(false);
    await context.close();
  }

  assert.deepEqual(errors, []);
  pass('PWA: ثبت سرویس‌ورکر، پیش‌کش پوسته و اجرای آفلاین پس از قطع اینترنت');
}

try {
  browser = await chromium.launch({ executablePath, headless: true });
  await runMainFlow();
  await runChangeWordFlow();
  await runCycleBoundaryFlow();
  await runFallbackFlow();
  await runResponsiveAndLightFlows();
  await runLayoutLockFlow();
  await runOfflinePwaFlow();
  console.log(`\nAll ${passed} E2E groups passed.`);
} catch (error) {
  console.error('\nE2E failed:', error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
}

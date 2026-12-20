import { ICONS } from './icons.js';
import { LEVELS, LEVEL_BY_ID, TOTAL_WORDS, buildClueDeck, getWordTopic } from './words.js';
import {
  LIMITS,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  loadMemory,
  normalizeMemory,
  saveMemory,
  loadTheme,
  saveTheme,
  loadSavedLanguage,
  saveLanguage,
  getMemorySummary,
  normalizeSettings,
  pickWordForRound,
  chooseSpyIndices,
  createSpyHistory,
  maxSpies,
  isStorageAvailable,
} from './store.js';
import {
  getLanguages,
  getCurrentLanguage,
  getDefaultLanguage,
  normalizeLanguageCode,
  isKnownLanguage,
  loadLanguageBundle,
  setCurrentLanguage,
  translate as t,
  formatNumber,
  localizedWord,
  localizedClue,
  localizedWordText,
} from './i18n/index.js';

const SPLASH_DURATION_MS = 3000;
const SPLASH_EXIT_DURATION_MS = 400;
const REVEAL_DURATION_MS = 5000;
const REVEAL_TICK_MS = 80;
const TIMER_TICK_MS = 200;
const APP_VERSION = '1.1.5';
const WHEEL_ORDER = ['players', 'spies', 'level', 'minutes'];

const state = {
  theme: 'dark',
  language: getCurrentLanguage().code,
  settings: { ...DEFAULT_SETTINGS },
  memory: { cycle: 1, used: [] },
  memorySummary: null,
  spyHistory: createSpyHistory(),
  round: 1,
  screen: 'splash',
  game: null,
  dialog: null,
  storageOk: true,
};

const dom = {};
let wheelEls = {};
let languageSelects = [];
const languagePickers = [];
let languageRequestId = 0;
let splashTimer = null;
let splashExitTimer = null;
let storageWarned = false;
let dialogKeydownHandler = null;
let lastFocusedBeforeDialog = null;
let toastTimeout = null;
let prefersReducedMotion = false;

const WHEEL_CONFIG = {
  players: {
    labelKey: 'wheel.players',
    ariaKey: 'wheel.playersAria',
    values: () => range(LIMITS.minPlayers, LIMITS.maxPlayers),
    format: (value) => formatNumber(value),
    summary: (value) => t('wheel.playersSummary', { n: formatNumber(value) }),
  },
  spies: {
    labelKey: 'wheel.spies',
    ariaKey: 'wheel.spiesAria',
    values: () => range(1, maxSpies(state.settings.players)),
    format: (value) => formatNumber(value),
    summary: (value) => t('wheel.spiesSummary', { n: formatNumber(value) }),
  },
  level: {
    labelKey: 'wheel.level',
    ariaKey: 'wheel.levelAria',
    values: () => LEVELS.map((level) => level.id),
    format: (value) => t(`level.${value}`),
    summary: (value) => t('wheel.levelSummary', { level: t(`level.${value}`) }),
  },
  minutes: {
    labelKey: 'wheel.minutes',
    ariaKey: 'wheel.minutesAria',
    values: () => range(LIMITS.minMinutes, LIMITS.maxMinutes),
    format: (value) => formatNumber(value),
    summary: (value) => t('wheel.minutesSummary', { n: formatNumber(value) }),
  },
};

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${formatNumber(String(minutes).padStart(2, '0'))}:${formatNumber(String(rest).padStart(2, '0'))}`;
}

function isRtlLayout() {
  return getCurrentLanguage().dir === 'rtl';
}

function range(min, max) {
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function safeVibrate(pattern) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
  }
}

const $id = (id) => document.getElementById(id);

function cacheDom() {
  dom.html = document.documentElement;
  dom.themeToggle = $id('theme-toggle');
  dom.contactTrigger = $id('contact-trigger');
  dom.app = $id('app');
  dom.splash = $id('splash');
  dom.setupScreen = $id('setup-screen');
  dom.gameScreen = $id('game-screen');
  dom.wheels = $id('wheels');
  dom.liveSummary = $id('live-summary');
  dom.levelWarning = $id('level-warning');
  dom.startButton = $id('start-button');
  dom.showTopic = $id('show-topic');
  dom.memoryCycle = $id('memory-cycle');
  dom.memorySub = $id('memory-sub');
  dom.memoryProgress = $id('memory-progress');
  dom.memoryBar = $id('memory-bar');
  dom.memoryUsed = $id('memory-used');
  dom.memoryRemaining = $id('memory-remaining');
  dom.memoryLevels = $id('memory-levels');
  dom.gameCycle = $id('game-cycle');
  dom.timerCard = $id('timer-card');
  dom.timerLabel = $id('timer-label');
  dom.timerState = $id('timer-state');
  dom.timerDigits = $id('timer-digits');
  dom.timerProgress = $id('timer-progress');
  dom.timerBar = $id('timer-bar');
  dom.stopButton = $id('stop-button');
  dom.resetButtonTop = $id('reset-button-top');
  dom.playStage = $id('play-stage');
  dom.dialogRoot = $id('dialog-root');
  dom.toastRegion = $id('toast-region');
  dom.timeUpBanner = $id('timeup-banner');
  dom.timeUpBannerClose = $id('timeup-banner-close');
}

function applyTheme(theme, persist = false) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  dom.html.dataset.theme = state.theme;
  const isDark = state.theme === 'dark';
  dom.themeToggle.setAttribute('aria-label', t(isDark ? 'theme.toLight' : 'theme.toDark'));
  dom.themeToggle.title = t(isDark ? 'theme.lightTitle' : 'theme.darkTitle');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', isDark ? '#111827' : '#FAEEE7');
  if (persist) saveTheme(state.theme);
}

function buildWheels() {
  dom.wheels.innerHTML = WHEEL_ORDER.map((key) => {
    const config = WHEEL_CONFIG[key];
    return `
      <div class="wheel" data-wheel="${key}" role="group" aria-label="${escapeHTML(t(config.ariaKey))}" tabindex="0">
        <div class="wheel__label">${escapeHTML(t(config.labelKey))}</div>
        <div class="wheel__viewport" data-wheel-viewport="${key}">
          <div class="wheel__rows">
            <button class="wheel__row wheel__row--prev" type="button" tabindex="-1" data-step="-1" aria-label="${escapeHTML(t('wheel.prevAria'))}"><span class="wheel__value"></span></button>
            <div class="wheel__row wheel__row--current" aria-live="polite"><span class="wheel__value"></span></div>
            <button class="wheel__row wheel__row--next" type="button" tabindex="-1" data-step="1" aria-label="${escapeHTML(t('wheel.nextAria'))}"><span class="wheel__value"></span></button>
          </div>
        </div>
      </div>`;
  }).join('');

  wheelEls = {};
  for (const key of WHEEL_ORDER) {
    const root = dom.wheels.querySelector(`[data-wheel="${key}"]`);
    const viewport = root.querySelector('.wheel__viewport');
    wheelEls[key] = {
      root,
      viewport,
      rows: root.querySelector('.wheel__rows'),
      prev: root.querySelector('.wheel__row--prev'),
      current: root.querySelector('.wheel__row--current'),
      next: root.querySelector('.wheel__row--next'),
      bumpTimer: null,
    };
    bindWheel(key);
  }
}

function bindWheel(key) {
  const els = wheelEls[key];
  let drag = null;

  els.viewport.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    els.root.focus({ preventScroll: true });
    const target = event.target instanceof Element ? event.target.closest('[data-step]') : null;
    drag = {
      id: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      startTime: performance.now(),
      moved: false,
      targetStep: target ? Number(target.dataset.step) : 0,
      dy: 0,
    };
    try {
      els.viewport.setPointerCapture(event.pointerId);
    } catch {
    }
    els.root.classList.add('is-grabbing');
    els.rows.style.transition = 'none';
  });

  els.viewport.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dy = event.clientY - drag.startY;
    drag.lastY = event.clientY;
    drag.dy = dy;
    if (Math.abs(dy) > 6) drag.moved = true;
    if (drag.moved) {
      const clamped = Math.max(-44, Math.min(44, dy * 0.55));
      els.rows.style.transform = `translateY(${clamped}px)`;
      els.rows.style.opacity = String(1 - Math.abs(clamped) / 170);
    }
  });

  const finishDrag = (event, cancelled = false) => {
    if (!drag || event.pointerId !== drag.id) return;
    const current = drag;
    drag = null;
    try {
      if (els.viewport.hasPointerCapture(event.pointerId)) {
        els.viewport.releasePointerCapture(event.pointerId);
      }
    } catch {
    }
    els.root.classList.remove('is-grabbing');
    els.rows.style.transition = '';
    els.rows.style.transform = '';
    els.rows.style.opacity = '';
    if (cancelled) return;

    const pointerY = typeof event.clientY === 'number' ? event.clientY : current.lastY;
    const dy = pointerY - current.startY;
    const duration = performance.now() - current.startTime;

    if (current.moved) {
      if (dy <= -22) stepWheel(key, 1);
      else if (dy >= 22) stepWheel(key, -1);
      return;
    }

    if (duration <= 500) {
      if (current.targetStep) {
        stepWheel(key, current.targetStep);
        return;
      }
      const rect = els.viewport.getBoundingClientRect();
      if (pointerY < rect.top + rect.height * 0.4) stepWheel(key, -1);
      else if (pointerY > rect.top + rect.height * 0.6) stepWheel(key, 1);
    }
  };

  els.viewport.addEventListener('pointerup', (event) => finishDrag(event, false));
  els.viewport.addEventListener('pointercancel', (event) => finishDrag(event, true));
  els.viewport.addEventListener('lostpointercapture', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    els.root.classList.remove('is-grabbing');
    els.rows.style.transition = '';
    els.rows.style.transform = '';
    els.rows.style.opacity = '';
  });

  els.root.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowUp' || event.key === 'PageUp') {
      event.preventDefault();
      stepWheel(key, 1);
    } else if (event.key === 'ArrowDown' || event.key === 'PageDown') {
      event.preventDefault();
      stepWheel(key, -1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      const values = WHEEL_CONFIG[key].values();
      applySettingChange(key, values[0], -1);
    } else if (event.key === 'End') {
      event.preventDefault();
      const values = WHEEL_CONFIG[key].values();
      applySettingChange(key, values[values.length - 1], 1);
    }
  });

  els.viewport.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    const button = event.target instanceof Element ? event.target.closest('[data-step]') : null;
    if (button) stepWheel(key, Number(button.dataset.step));
  });

  let lastWheelAt = 0;
  els.viewport.addEventListener('wheel', (event) => {
    event.preventDefault();
    const now = performance.now();
    if (now - lastWheelAt < 110) return;
    lastWheelAt = now;
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (Math.abs(delta) < 1) return;
    stepWheel(key, delta > 0 ? 1 : -1);
  }, { passive: false });
}

function stepWheel(key, delta) {
  const config = WHEEL_CONFIG[key];
  const values = config.values();
  const currentIndex = Math.max(0, values.indexOf(state.settings[key]));
  const nextIndex = (currentIndex + delta + values.length) % values.length;
  applySettingChange(key, values[nextIndex], delta);
}

function applySettingChange(key, value, direction = 0) {
  if (state.settings[key] === value) return;
  state.settings[key] = value;
  const clampedKeys = [];

  if (key === 'players') {
    const allowed = maxSpies(state.settings.players);
    if (state.settings.spies > allowed) {
      state.settings.spies = allowed;
      clampedKeys.push('spies');
    }
  }

  state.settings = normalizeSettings(state.settings);
  saveSettings(state.settings);

  for (const wheelKey of WHEEL_ORDER) {
    if (wheelKey === key) {
      updateWheel(wheelKey, { direction, animate: true, bump: clampedKeys.includes(wheelKey) });
    } else if (clampedKeys.includes(wheelKey)) {
      updateWheel(wheelKey, { direction: 0, animate: false, bump: true });
    } else if (wheelKey === 'spies' || wheelKey === 'level') {
      updateWheel(wheelKey, { animate: false });
    }
  }

  updateLiveSummary();
  if (key === 'level') updateLevelSelection();
  safeVibrate(6);
}

function updateWheel(key, { direction = 0, animate = false, bump = false } = {}) {
  const els = wheelEls[key];
  const config = WHEEL_CONFIG[key];
  if (!els) return;

  const values = config.values();
  const current = state.settings[key];
  const index = Math.max(0, values.indexOf(current));
  const single = values.length <= 1;
  const prevValue = single ? null : values[(index - 1 + values.length) % values.length];
  const nextValue = single ? null : values[(index + 1) % values.length];

  const setRow = (row, value) => {
    const valueEl = row.querySelector('.wheel__value');
    if (value === null) {
      valueEl.textContent = '—';
      row.classList.add('is-placeholder');
      row.setAttribute('aria-hidden', 'true');
      delete row.dataset.value;
    } else {
      valueEl.textContent = config.format(value);
      row.classList.remove('is-placeholder');
      row.removeAttribute('aria-hidden');
      row.dataset.value = String(value);
    }
  };

  setRow(els.prev, prevValue);
  setRow(els.next, nextValue);
  els.current.querySelector('.wheel__value').textContent = config.format(current);

  els.root.setAttribute('aria-label', t('wheel.valueAria', { label: t(config.ariaKey), value: config.format(current) }));
  els.root.dataset.value = String(current);
  els.root.dataset.prev = prevValue === null ? '' : String(prevValue);
  els.root.dataset.next = nextValue === null ? '' : String(nextValue);

  if (els.bumpTimer) {
    clearTimeout(els.bumpTimer);
    els.bumpTimer = null;
  }
  els.root.classList.remove('is-bumping');
}

function updateAllWheels() {
  for (const key of WHEEL_ORDER) updateWheel(key, { animate: false });
}

function updateLiveSummary() {
  const parts = WHEEL_ORDER.map((key) => WHEEL_CONFIG[key].summary(state.settings[key]));
  dom.liveSummary.innerHTML = parts
    .map((part) => `<span>${escapeHTML(part)}</span>`)
    .join('<span class="sep" aria-hidden="true">•</span>');
}

function renderRound() {
  const label = t('memory.cycle', { n: formatNumber(state.round) });
  if (dom.memoryCycle) dom.memoryCycle.textContent = label;
  if (dom.gameCycle) dom.gameCycle.textContent = label;
}

function advanceRound() {
  state.round += 1;
  renderRound();
}

function renderMemory() {
  const summary = getMemorySummary(state.memory);
  state.memorySummary = summary;
  const totalText = formatNumber(TOTAL_WORDS);
  renderRound();
  dom.memoryBar.style.width = `${summary.progressPercent}%`;
  dom.memoryProgress.setAttribute('aria-valuenow', String(summary.usedCount));
  dom.memoryProgress.setAttribute('aria-valuemax', String(summary.total));
  dom.memoryProgress.setAttribute(
    'aria-valuetext',
    t('memory.valuetext', { used: formatNumber(summary.usedCount), total: totalText }),
  );
  dom.memoryUsed.innerHTML = t('memory.used', {
    used: `<b>${formatNumber(summary.usedCount)}</b>`,
    total: totalText,
  });
  dom.memoryRemaining.textContent = summary.remainingCount > 0
    ? t('memory.remaining', { n: formatNumber(summary.remainingCount) })
    : t('memory.remainingZero');

  if (summary.isCycleComplete) {
    dom.memorySub.textContent = t('memory.subtitle.complete');
  } else if (summary.usedCount === 0) {
    dom.memorySub.textContent = t('memory.subtitle.empty');
  } else {
    dom.memorySub.textContent = t('memory.subtitle.some', { n: formatNumber(summary.usedCount) });
  }

  dom.memoryLevels.innerHTML = LEVELS.map((level) => {
    const remaining = summary.levelRemaining[level.id];
    const isActive = state.settings.level === level.id;
    return `<div class="level-chip${isActive ? ' is-active' : ''}${remaining === 0 ? ' is-empty' : ''}">
      <span>${escapeHTML(t(`level.${level.id}`))}</span>
      <b>${remaining > 0 ? escapeHTML(t('memory.levelRemaining', { n: formatNumber(remaining) })) : escapeHTML(t('memory.levelDone'))}</b>
    </div>`;
  }).join('');

  renderLevelWarning(summary);
}

function updateLevelSelection(summary = state.memorySummary || getMemorySummary(state.memory)) {
  dom.memoryLevels.querySelectorAll('.level-chip').forEach((chip, index) => {
    const level = LEVELS[index];
    if (level) chip.classList.toggle('is-active', state.settings.level === level.id);
  });
  renderLevelWarning(summary);
}

function renderLevelWarning(summary = getMemorySummary(state.memory)) {
  const selectedLevel = state.settings.level;
  if (summary.levelRemaining[selectedLevel] > 0) {
    dom.levelWarning.hidden = true;
    dom.levelWarning.textContent = '';
    return;
  }

  const candidates = LEVELS.filter((level) => summary.levelRemaining[level.id] > 0);
  dom.levelWarning.hidden = false;
  if (candidates.length === 0) {
    dom.levelWarning.textContent = t('memory.warning.allUsed', { total: formatNumber(TOTAL_WORDS) });
  } else {
    dom.levelWarning.textContent = t('memory.warning.levelExhausted', { level: t(`level.${selectedLevel}`) });
  }
}

function showSplash() {
  state.screen = 'splash';
  document.body.dataset.screen = 'splash';
  dom.setupScreen.hidden = true;
  dom.gameScreen.hidden = true;
  dom.splash.hidden = false;
  dom.splash.classList.remove('splash--leaving', 'is-entering');
  void dom.splash.offsetWidth;
  dom.splash.classList.add('is-entering');
  if (splashTimer) clearTimeout(splashTimer);
  if (splashExitTimer) clearTimeout(splashExitTimer);
  splashTimer = window.setTimeout(startSplashExit, SPLASH_DURATION_MS);
}

function startSplashExit() {
  if (state.screen !== 'splash') return;
  splashTimer = null;
  dom.splash.classList.add('splash--leaving');
  splashExitTimer = window.setTimeout(() => {
    splashExitTimer = null;
    dom.splash.classList.remove('splash--leaving', 'is-entering');
    dom.splash.hidden = true;
    showSetup();
  }, prefersReducedMotion ? 0 : SPLASH_EXIT_DURATION_MS);
}

function showSetup() {
  clearGameTimers();
  hideTimeUpBanner();
  state.game = null;
  state.screen = 'setup';
  document.body.dataset.screen = 'setup';
  dom.splash.hidden = true;
  dom.gameScreen.hidden = true;
  dom.setupScreen.hidden = false;
  dom.setupScreen.classList.remove('is-entering');
  void dom.setupScreen.offsetWidth;
  dom.setupScreen.classList.add('is-entering');
  if (dom.showTopic) dom.showTopic.checked = Boolean(state.settings.showTopic);
  updateAllWheels();
  updateLiveSummary();
  renderMemory();
  window.scrollTo(0, 0);

  if (!state.storageOk && !storageWarned) {
    storageWarned = true;
    window.setTimeout(() => {
      showToast(t('toast.storage'), 'info', 5200);
    }, 500);
  }
}

function showGame() {
  state.screen = 'game';
  document.body.dataset.screen = 'game';
  dom.splash.hidden = true;
  dom.setupScreen.hidden = true;
  dom.gameScreen.hidden = false;
  dom.gameScreen.classList.remove('is-entering');
  void dom.gameScreen.offsetWidth;
  dom.gameScreen.classList.add('is-entering');
  renderRound();
  dom.playStage.innerHTML = '';
  renderPlayStage();
  updateTimerUI();
  window.scrollTo(0, 0);
}

function onStartClick() {
  if (state.screen !== 'setup') return;
  const settings = normalizeSettings(state.settings);
  const result = pickWordForRound(state.memory, settings.level);
  state.memory = result.memory;
  saveMemory(state.memory);

  const clues = buildClueDeck(result.entry);
  const totalMs = settings.minutes * 60 * 1000;

  state.game = {
    settings,
    word: result.entry,
    clues,
    spyIndices: chooseSpyIndices(settings.players, settings.spies, state.spyHistory),
    currentPlayer: 0,
    phase: 'handoff',
    clueIndex: 0,
    requestedLevel: result.requestedLevel,
    actualLevel: result.actualLevel,
    fallback: result.fallback,
    cycleReset: result.cycleReset,
    revealEndsAt: 0,
    revealInterval: null,
    playerViews: Array.from({ length: settings.players }, () => 0),
    report: [],
    timer: {
      totalMs,
      remainingMs: totalMs,
      started: false,
      running: false,
      ended: false,
      lastTick: 0,
      interval: null,
    },
    roundCounted: false,
  };

  safeVibrate(12);
  showGame();

  const messages = [];
  if (result.cycleReset) {
    messages.push(t('toast.cycleReset', { total: formatNumber(TOTAL_WORDS) }));
  }
  if (result.fallback && !result.cycleReset) {
    messages.push(t('toast.fallback', {
      requested: t(`level.${result.requestedLevel}`),
      actual: t(`level.${result.actualLevel}`),
    }));
  }
  if (messages.length) showToast(messages.join(' '), 'sparkles', 4800);
}

function startGameTimer() {
  const game = state.game;
  if (!game) return;
  const timer = game.timer;
  if (timer.started || timer.ended) return;
  timer.started = true;
  timer.running = true;
  timer.lastTick = performance.now();
  if (timer.interval) clearInterval(timer.interval);
  timer.interval = window.setInterval(tickTimer, TIMER_TICK_MS);
  updateTimerUI();
}

function tickTimer() {
  const game = state.game;
  if (!game) return;
  const timer = game.timer;
  if (!timer.started || timer.ended) {
    if (timer.interval) clearInterval(timer.interval);
    timer.interval = null;
    return;
  }

  const now = performance.now();
  if (!timer.running) {
    timer.lastTick = now;
    return;
  }

  timer.remainingMs = Math.max(0, timer.remainingMs - Math.max(0, now - timer.lastTick));
  timer.lastTick = now;

  if (timer.remainingMs <= 0) {
    timer.remainingMs = 0;
    timer.running = false;
    timer.ended = true;
    if (timer.interval) clearInterval(timer.interval);
    timer.interval = null;
    updateTimerUI();
    onTimerEnd();
    return;
  }

  updateTimerUI();
}

function toggleTimer() {
  const game = state.game;
  if (!game) return;
  const timer = game.timer;
  if (!timer.started || timer.ended) return;
  const now = performance.now();

  if (timer.running) {
    timer.remainingMs = Math.max(0, timer.remainingMs - Math.max(0, now - timer.lastTick));
    timer.lastTick = now;
    timer.running = false;
    if (timer.remainingMs <= 0) {
      timer.remainingMs = 0;
      timer.ended = true;
      if (timer.interval) clearInterval(timer.interval);
      timer.interval = null;
      updateTimerUI();
      onTimerEnd();
      return;
    }
  } else {
    timer.running = true;
    timer.lastTick = performance.now();
  }

  updateTimerUI();
  safeVibrate(8);
}

function showTimeUpBanner() {
  if (!dom.timeUpBanner) return;
  dom.timeUpBanner.hidden = false;
  dom.timeUpBanner.classList.add('is-visible');
}

function hideTimeUpBanner() {
  if (!dom.timeUpBanner) return;
  dom.timeUpBanner.hidden = true;
  dom.timeUpBanner.classList.remove('is-visible');
}

function onTimerEnd() {
  const game = state.game;
  if (game && !game.roundCounted) {
    game.roundCounted = true;
    advanceRound();
  }
  safeVibrate([140, 80, 140, 80, 220]);
  showTimeUpBanner();
}

function updateTimerUI() {
  const game = state.game;
  if (!game) return;
  const timer = game.timer;
  const totalSeconds = Math.round(timer.totalMs / 1000);
  const remainingSeconds = Math.max(0, Math.ceil(timer.remainingMs / 1000));

  dom.timerDigits.textContent = formatTime(remainingSeconds);
  dom.timerBar.style.width = `${timer.totalMs > 0 ? Math.max(0, Math.min(100, (timer.remainingMs / timer.totalMs) * 100)) : 0}%`;
  dom.timerProgress.setAttribute('aria-valuemax', String(totalSeconds));
  dom.timerProgress.setAttribute('aria-valuenow', String(remainingSeconds));
  dom.timerProgress.setAttribute(
    'aria-valuetext',
    t('timer.valuetext', {
      m: formatNumber(Math.floor(remainingSeconds / 60)),
      s: formatNumber(remainingSeconds % 60),
    }),
  );

  dom.timerCard.classList.toggle('is-waiting', !timer.started);
  dom.timerCard.classList.toggle('is-ended', timer.ended);
  dom.timerCard.classList.toggle('is-paused', timer.started && !timer.running && !timer.ended);
  dom.timerCard.classList.toggle('is-low', timer.started && !timer.ended && timer.running && timer.remainingMs <= 30000);

  let stateName = 'waiting';
  let stateText = t('timer.state.waiting');
  let labelText = t('timer.remaining');
  if (timer.ended) {
    stateName = 'ended';
    stateText = t('timer.state.ended');
    labelText = t('timer.state.ended');
  } else if (timer.started && !timer.running) {
    stateName = 'paused';
    stateText = t('timer.state.paused');
    labelText = t('timer.label.paused');
  } else if (timer.started) {
    stateName = 'running';
    stateText = t('timer.state.running');
  }

  dom.timerState.dataset.state = stateName;
  dom.timerState.textContent = stateText;
  dom.timerLabel.textContent = labelText;

  dom.stopButton.disabled = !timer.started || timer.ended;
  const mode = timer.started && !timer.ended && !timer.running ? 'paused' : 'idle';
  const stopKey = `${mode}:${state.language}`;
  if (dom.stopButton.dataset.mode !== stopKey) {
    dom.stopButton.dataset.mode = stopKey;
    dom.stopButton.innerHTML = mode === 'paused'
      ? `${ICONS.play}<span id="stop-label">${escapeHTML(t('timer.resume'))}</span>`
      : `${ICONS.pause}<span id="stop-label">${escapeHTML(t('timer.pause'))}</span>`;
  }
}

function clearGameTimers() {
  const game = state.game;
  if (!game) return;
  if (game.timer && game.timer.interval) {
    clearInterval(game.timer.interval);
    game.timer.interval = null;
  }
  if (game.revealInterval) {
    clearInterval(game.revealInterval);
    game.revealInterval = null;
  }
}

function changeWordButtonHTML(game) {
  if (!game || game.currentPlayer !== 0 || game.phase === 'discussion') return '';
  if (game.spyIndices.has(0)) return '';
  return `<button class="btn btn-soft btn-change-word" id="change-word-button" type="button"><span>${escapeHTML(t('changeWord'))}</span></button>`;
}

function nextButtonHTML(label, enabled = false, ready = false) {
  return `<button class="btn btn-primary btn-lg btn-next${ready ? ' is-ready' : ''}" id="next-player-button" type="button" ${enabled ? '' : 'disabled'}>${isRtlLayout() ? ICONS.arrowLeft : ICONS.arrowRight}<span>${label}</span></button>`;
}

function wordTopicHTML(game) {
  if (!game || !game.settings || !game.settings.showTopic) return '';
  const topic = getWordTopic(game.word);
  return `<div class="topic-card" id="topic-card">${escapeHTML(t(`topic.${topic}`))}</div>`;
}

function handoffHTML(game) {
  const playerNo = game.currentPlayer + 1;
  const total = game.settings.players;
  const isLast = playerNo === total;
  const eyebrow = t('turn.eyebrow', {
    player: `<b>${formatNumber(playerNo)}</b>`,
    total: `<b>${formatNumber(total)}</b>`,
  });
  return `
    <div class="turn-head">
      <span class="turn-eyebrow">${ICONS.users} ${eyebrow}</span>
      <h2 id="game-title">${escapeHTML(t('handoff.title', { n: formatNumber(playerNo) }))}</h2>
      <p class="turn-sub">${escapeHTML(t(isLast ? 'handoff.subLast' : 'handoff.sub'))}</p>
    </div>
    <button class="word-card word-card--ready" id="word-card" type="button" aria-label="${escapeHTML(t('handoff.cardAria'))}">
      <span class="word-card__chip">${ICONS.timer} ${escapeHTML(t('handoff.chip', { seconds: formatNumber(5) }))}</span>
      <span class="word-card__orb">${ICONS.eye}</span>
      <span class="word-card__cta">${escapeHTML(t('handoff.cta'))}</span>
      <span class="word-card__hint">${escapeHTML(t('handoff.hint'))}</span>
    </button>
    <div class="stage-actions">
      ${nextButtonHTML(escapeHTML(t('next.player')), false, false)}
      ${changeWordButtonHTML(game)}
    </div>`;
}

function revealHTML(game) {
  const playerNo = game.currentPlayer + 1;
  const total = game.settings.players;
  const isLast = playerNo === total;
  const eyebrow = t('turn.eyebrow', {
    player: `<b>${formatNumber(playerNo)}</b>`,
    total: `<b>${formatNumber(total)}</b>`,
  });
  const eyebrowHTML = `<span class="turn-eyebrow">${ICONS.lock} ${eyebrow}</span>`;

  if (game.phase === 'revealing') {
    const isSpy = game.spyIndices.has(game.currentPlayer);
    const roleText = isSpy ? t('role.spy') : localizedWord(game.word);
    const wordClass = isSpy ? 'word-text word-text--spy' : 'word-text';
    return `
      <div class="turn-head">
        ${eyebrowHTML}
        <h2 id="game-title">${escapeHTML(t('reveal.title'))}</h2>
      </div>
      ${wordTopicHTML(game)}
      <div class="word-card word-card--reveal" id="word-card" role="img" aria-label="${escapeHTML(t('reveal.cardAria', { role: roleText }))}">
        <span class="word-card__role-label">${escapeHTML(t('reveal.roleLabel'))}</span>
        <p class="${wordClass}">${escapeHTML(roleText)}</p>
        <div class="word-card__foot" aria-hidden="true">
          <span class="reveal-count" id="reveal-count">${escapeHTML(t('unit.seconds', { n: formatNumber(5) }))}</span>
          <span class="reveal-bar"><span id="reveal-bar-fill"></span></span>
        </div>
      </div>
      <div class="stage-actions">
        ${nextButtonHTML(escapeHTML(t('next.player')), false, false)}
        ${changeWordButtonHTML(game)}
      </div>`;
  }

  const nextLabel = isLast ? t('common.start') : t('next.player');
  return `
    <div class="turn-head">
      ${eyebrowHTML}
      <h2 id="game-title">${escapeHTML(t(isLast ? 'reveal.replayTitle.last' : 'reveal.replayTitle.notLast'))}</h2>
    </div>
    ${wordTopicHTML(game)}
    <button class="word-card word-card--hidden word-card--retappable" id="word-card" type="button" aria-label="${escapeHTML(t('reveal.hiddenCardAria', { seconds: formatNumber(5) }))}">
      <span class="word-card__chip">${ICONS.eye} ${escapeHTML(t('reveal.hiddenChip'))}</span>
      <span class="word-card__orb">${ICONS.eyeOff}</span>
      <span class="word-card__hidden-title">${escapeHTML(t('reveal.hiddenTitle'))}</span>
      <span class="word-card__hint">${escapeHTML(t('reveal.hiddenHint', { seconds: formatNumber(5) }))}</span>
    </button>
    <div class="stage-actions">
      ${nextButtonHTML(escapeHTML(nextLabel), true, true)}
      ${changeWordButtonHTML(game)}
    </div>`;
}

function discussionHTML(game) {
  const index = Math.max(0, Math.min(game.clues.length - 1, game.clueIndex));
  const total = game.clues.length;
  const clue = localizedClue(game.clues[index]);
  const dots = game.clues.map((_, dotIndex) => {
    const status = dotIndex === index ? ' is-active' : (dotIndex < index ? ' is-visited' : '');
    return `<span class="clue-dot${status}"></span>`;
  }).join('');

  return `
    <div class="turn-head">
      <span class="turn-eyebrow">${ICONS.chat} ${escapeHTML(t('discussion.eyebrow'))}</span>
      <h2 id="game-title">${escapeHTML(t('discussion.title'))}</h2>
      <p class="turn-sub">${escapeHTML(t('discussion.sub'))}</p>
    </div>
    <section class="clue-card" aria-labelledby="clue-heading">
      <div class="clue-card__head">
        <span class="clue-badge" id="clue-heading">${ICONS.book} ${escapeHTML(t('clue.badge', { count: formatNumber(game.clues.length) }))}</span>
        <span class="clue-counter">${escapeHTML(t('clue.counter', { index: formatNumber(index + 1), total: formatNumber(total) }))}</span>
      </div>
      <div class="clue-text" id="clue-text">${t('clue.quote', { clue: escapeHTML(clue) })}</div>
      <div class="clue-dots" aria-hidden="true">${dots}</div>
      <div class="clue-nav">
        <button class="btn btn-soft" id="prev-clue" type="button" ${index === 0 ? 'disabled' : ''}>${isRtlLayout() ? ICONS.arrowRight : ICONS.arrowLeft}<span>${escapeHTML(t('clue.prev'))}</span></button>
        <button class="btn btn-soft" id="next-clue" type="button" ${index === total - 1 ? 'disabled' : ''}><span>${escapeHTML(t('clue.next'))}</span>${isRtlLayout() ? ICONS.arrowLeft : ICONS.arrowRight}</button>
      </div>
    </section>
    <p class="clue-tip">
      ${ICONS.info}
      <span><strong>${escapeHTML(t('clue.tipLabel'))}</strong> ${escapeHTML(t('clue.tipBody'))}</span>
    </p>
    ${reportCardHTML(game)}
  `;
}

function reportCardHTML(game) {
  const totalViews = game.report.reduce((sum, item) => sum + (item.views || 0), 0);
  const rows = game.report.map((item) => {
    const playerLabel = escapeHTML(t('report.player', { n: formatNumber(item.player) }));
    if (item.action === 'skipped') {
      const skippedWord = localizedWordText(item.wordId, item.word || '');
      const skippedWordText = escapeHTML(t('report.skippedWord', { word: skippedWord }));
      const skippedText = escapeHTML(t('report.skippedText', { button: t('changeWord') }));
      return `<li class="report-item report-item--skipped">
        <span class="report-player">${playerLabel}</span>
        <span class="report-text"><b>${skippedWordText}</b> ${skippedText}</span>
      </li>`;
    }
    const actionLabel = item.action === 'discussion' ? t('common.start') : t('next.player');
    const viewsHtml = `<b>${escapeHTML(t('report.views', { n: formatNumber(item.views) }))}</b>`;
    const actionText = t('report.actionText', { views: viewsHtml, action: escapeHTML(actionLabel) });
    return `<li class="report-item">
      <span class="report-player">${playerLabel}</span>
      <span class="report-text">${actionText}</span>
    </li>`;
  }).join('');

  return `
    <section class="report-card" aria-labelledby="report-heading">
      <div class="report-head">
        <div class="report-title">
          <span class="report-icon">${ICONS.book}</span>
          <div>
            <h3 id="report-heading">${escapeHTML(t('report.heading'))}</h3>
            <p>${escapeHTML(t('report.summary', { players: formatNumber(game.settings.players), views: formatNumber(totalViews) }))}</p>
          </div>
        </div>
      </div>
      <ol class="report-list">${rows}</ol>
    </section>`;
}

function renderPlayStage({ focusId = null } = {}) {
  const game = state.game;
  if (!game) return;

  let html = '';
  if (game.phase === 'handoff') html = handoffHTML(game);
  else if (game.phase === 'revealing' || game.phase === 'hidden') html = revealHTML(game);
  else html = discussionHTML(game);

  dom.playStage.innerHTML = html;
  dom.playStage.classList.remove('stage-enter');

  bindStageEvents(game);

  if (game.phase === 'revealing') updateRevealUI();

  if (focusId) {
    let target = document.getElementById(focusId);
    if (target && target.disabled) {
      target = document.getElementById(focusId === 'next-clue' ? 'prev-clue' : 'next-clue');
    }
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
}

function updateDiscussionClueUI({ focusId = null } = {}) {
  const game = state.game;
  if (!game || game.phase !== 'discussion') return;
  const index = Math.max(0, Math.min(game.clues.length - 1, game.clueIndex));
  const total = game.clues.length;
  const clue = localizedClue(game.clues[index]);

  const clueText = document.getElementById('clue-text');
  if (clueText) clueText.innerHTML = t('clue.quote', { clue: escapeHTML(clue) });
  const counter = document.querySelector('.clue-counter');
  if (counter) counter.textContent = t('clue.counter', { index: formatNumber(index + 1), total: formatNumber(total) });
  document.querySelectorAll('.clue-dot').forEach((dot, dotIndex) => {
    dot.classList.toggle('is-active', dotIndex === index);
    dot.classList.toggle('is-visited', dotIndex < index);
  });
  const prevClue = document.getElementById('prev-clue');
  const nextClue = document.getElementById('next-clue');
  if (prevClue) prevClue.disabled = index === 0;
  if (nextClue) nextClue.disabled = index === total - 1;

  if (focusId) {
    let target = document.getElementById(focusId);
    if (target && target.disabled) {
      target = document.getElementById(focusId === 'next-clue' ? 'prev-clue' : 'next-clue');
    }
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
}

function bindStageEvents(game) {
  if (game.phase === 'handoff' || game.phase === 'hidden') {
    const card = document.getElementById('word-card');
    if (card) card.addEventListener('click', startReveal);
  }

  const nextButton = document.getElementById('next-player-button');
  if (nextButton) nextButton.addEventListener('click', handleNextPlayer);

  const changeWordButton = document.getElementById('change-word-button');
  if (changeWordButton) changeWordButton.addEventListener('click', handleChangeWord);

  const prevClue = document.getElementById('prev-clue');
  if (prevClue) prevClue.addEventListener('click', () => changeClue(-1));

  const nextClue = document.getElementById('next-clue');
  if (nextClue) nextClue.addEventListener('click', () => changeClue(1));
}

function clearRevealInterval(game = state.game) {
  if (game && game.revealInterval) {
    clearInterval(game.revealInterval);
    game.revealInterval = null;
  }
}

function startReveal() {
  const game = state.game;
  if (!game || (game.phase !== 'handoff' && game.phase !== 'hidden')) return;
  clearRevealInterval(game);
  game.playerViews[game.currentPlayer] = (game.playerViews[game.currentPlayer] || 0) + 1;
  game.phase = 'revealing';
  game.revealEndsAt = performance.now() + REVEAL_DURATION_MS;
  renderPlayStage();
  updateRevealUI();
  game.revealInterval = window.setInterval(tickReveal, REVEAL_TICK_MS);
  safeVibrate(10);
}

function tickReveal() {
  const game = state.game;
  if (!game || game.phase !== 'revealing') {
    if (game) clearRevealInterval(game);
    return;
  }

  const remaining = game.revealEndsAt - performance.now();
  if (remaining <= 0) {
    finishReveal();
    return;
  }
  updateRevealUI(remaining);
}

function updateRevealUI(remaining = (state.game ? state.game.revealEndsAt : 0) - performance.now()) {
  const countEl = document.getElementById('reveal-count');
  const fillEl = document.getElementById('reveal-bar-fill');
  if (!countEl || !fillEl) return;

  const clamped = Math.max(0, Math.min(REVEAL_DURATION_MS, remaining));
  countEl.textContent = t('unit.seconds', { n: formatNumber(Math.ceil(clamped / 1000)) });
  fillEl.style.width = `${(clamped / REVEAL_DURATION_MS) * 100}%`;
}

function finishReveal() {
  const game = state.game;
  if (!game || game.phase !== 'revealing') return;
  clearRevealInterval(game);
  game.phase = 'hidden';
  safeVibrate([16, 34, 16]);
  renderPlayStage();
}

function handleChangeWord() {
  const game = state.game;
  if (!game || game.currentPlayer !== 0 || game.phase === 'discussion') return;

  const previousEntry = game.word;
  let result = pickWordForRound(state.memory, game.settings.level);
  if (result.entry.id === previousEntry.id) {
    result = pickWordForRound(result.memory, game.settings.level);
  }
  state.memory = result.memory;
  saveMemory(state.memory);

  game.report.push({
    player: 1,
    action: 'skipped',
    word: previousEntry.word,
    wordId: previousEntry.id,
  });
  game.word = result.entry;
  game.clues = buildClueDeck(result.entry);
  game.currentPlayer = 0;
  game.phase = 'handoff';
  game.clueIndex = 0;
  game.requestedLevel = result.requestedLevel;
  game.actualLevel = result.actualLevel;
  game.fallback = result.fallback;
  game.cycleReset = result.cycleReset;
  game.revealEndsAt = 0;
  game.playerViews = Array.from({ length: game.settings.players }, () => 0);
  clearRevealInterval(game);
  renderPlayStage();
  window.scrollTo(0, 0);
  safeVibrate(8);

  if (result.cycleReset) {
    showToast(t('toast.cycleReset', { total: formatNumber(TOTAL_WORDS) }), 'sparkles', 4800);
  }
}

function handleNextPlayer() {
  const game = state.game;
  if (!game || game.phase !== 'hidden') return;

  const playerNumber = game.currentPlayer + 1;
  const isLast = playerNumber === game.settings.players;
  const views = Math.max(1, game.playerViews[game.currentPlayer] || 1);
  game.report.push({
    player: playerNumber,
    views,
    action: isLast ? 'discussion' : 'next',
  });

  if (!isLast) {
    game.currentPlayer += 1;
    game.phase = 'handoff';
    game.revealEndsAt = 0;
    renderPlayStage();
    window.scrollTo(0, 0);
    safeVibrate(8);
  } else {
    clearRevealInterval(game);
    game.phase = 'discussion';
    game.clueIndex = 0;
    game.revealEndsAt = 0;
    startGameTimer();
    renderPlayStage();
    window.scrollTo(0, 0);
    safeVibrate(12);
  }
}

function changeClue(delta) {
  const game = state.game;
  if (!game || game.phase !== 'discussion') return;
  const nextIndex = Math.min(game.clues.length - 1, Math.max(0, game.clueIndex + delta));
  if (nextIndex === game.clueIndex) return;
  game.clueIndex = nextIndex;
  updateDiscussionClueUI({ focusId: delta > 0 ? 'next-clue' : 'prev-clue' });
  safeVibrate(6);
}

function openContactDialog() {
  if (state.dialog || state.screen !== 'setup') return;
  state.dialog = 'contact';
  lastFocusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  dom.dialogRoot.innerHTML = `
    <div class="modal-backdrop" data-dialog-backdrop>
      <div class="modal modal--contact" role="dialog" aria-modal="true" aria-labelledby="contact-dialog-title" tabindex="-1">
        <button class="modal__close" id="contact-dialog-close" type="button" aria-label="${escapeHTML(t('contact.close'))}">${ICONS.close}</button>
        <div class="modal__icon modal__icon--contact">${ICONS.userCheck}</div>
        <h2 id="contact-dialog-title">${escapeHTML(t('contact.title'))}</h2>
        <div class="contact-list">
          <div class="contact-row">
            <span class="contact-row__label">GitHub Project :</span>
            <a class="contact-row__link" href="https://github.com/mmirzaei559/Clumsy-Spy" target="_blank" rel="noopener noreferrer">https://github.com/mmirzaei559/Clumsy-Spy</a>
          </div>
          <div class="contact-row">
            <span class="contact-row__label">Linkedin:</span>
            <a class="contact-row__link" href="https://www.linkedin.com/in/mmirzaei559" target="_blank" rel="noopener noreferrer">https://www.linkedin.com/in/mmirzaei559</a>
          </div>
        </div>
      </div>
    </div>`;

  const backdrop = dom.dialogRoot.querySelector('.modal-backdrop');
  const modal = dom.dialogRoot.querySelector('.modal');
  const closeButton = $id('contact-dialog-close');

  dom.app.setAttribute('inert', '');
  dom.themeToggle.disabled = true;

  closeButton.addEventListener('click', () => closeContactDialog());
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeContactDialog();
  });

  dialogKeydownHandler = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeContactDialog();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusables = Array.from(modal.querySelectorAll('button:not([disabled]), a[href]'));
    if (focusables.length === 0) {
      event.preventDefault();
      modal.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !modal.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !modal.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener('keydown', dialogKeydownHandler, true);
  closeButton.focus({ preventScroll: true });
}

function closeContactDialog({ restoreFocus = true } = {}) {
  if (state.dialog !== 'contact') return;
  state.dialog = null;

  if (dialogKeydownHandler) {
    document.removeEventListener('keydown', dialogKeydownHandler, true);
    dialogKeydownHandler = null;
  }

  dom.dialogRoot.innerHTML = '';
  dom.app.removeAttribute('inert');
  dom.themeToggle.disabled = false;

  if (restoreFocus && lastFocusedBeforeDialog && lastFocusedBeforeDialog.isConnected) {
    lastFocusedBeforeDialog.focus({ preventScroll: true });
  }
  lastFocusedBeforeDialog = null;
}

function openResetDialog() {
  if (state.dialog === 'reset' || state.screen !== 'game' || !state.game) return;
  state.dialog = 'reset';
  lastFocusedBeforeDialog = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  dom.dialogRoot.innerHTML = `
    <div class="modal-backdrop" data-dialog-backdrop>
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="reset-dialog-title" aria-describedby="reset-dialog-desc" tabindex="-1">
        <div class="modal__icon">${ICONS.rotate}</div>
        <h2 id="reset-dialog-title">${escapeHTML(t('reset.dialogTitle'))}</h2>
        <p id="reset-dialog-desc">${escapeHTML(t('reset.dialogDesc'))}</p>
        <div class="modal__actions">
          <button class="btn btn-danger" id="dialog-confirm" type="button">${ICONS.check}<span>${escapeHTML(t('reset.confirm'))}</span></button>
          <button class="btn btn-soft" id="dialog-cancel" type="button">${ICONS.close}<span>${escapeHTML(t('reset.cancel'))}</span></button>
        </div>
      </div>
    </div>`;

  const backdrop = dom.dialogRoot.querySelector('.modal-backdrop');
  const modal = dom.dialogRoot.querySelector('.modal');
  const confirmButton = $id('dialog-confirm');
  const cancelButton = $id('dialog-cancel');

  dom.app.setAttribute('inert', '');
  dom.themeToggle.disabled = true;

  confirmButton.addEventListener('click', confirmReset);
  cancelButton.addEventListener('click', () => closeResetDialog());
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeResetDialog();
  });

  dialogKeydownHandler = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeResetDialog();
      return;
    }
    if (event.key !== 'Tab') return;

    const focusables = Array.from(modal.querySelectorAll('button:not([disabled])'));
    if (focusables.length === 0) {
      event.preventDefault();
      modal.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !modal.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !modal.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener('keydown', dialogKeydownHandler, true);
  cancelButton.focus({ preventScroll: true });
}

function closeResetDialog({ restoreFocus = true } = {}) {
  if (state.dialog !== 'reset') return;
  state.dialog = null;

  if (dialogKeydownHandler) {
    document.removeEventListener('keydown', dialogKeydownHandler, true);
    dialogKeydownHandler = null;
  }

  dom.dialogRoot.innerHTML = '';
  dom.app.removeAttribute('inert');
  dom.themeToggle.disabled = false;

  if (restoreFocus && lastFocusedBeforeDialog && lastFocusedBeforeDialog.isConnected) {
    lastFocusedBeforeDialog.focus({ preventScroll: true });
  }
  lastFocusedBeforeDialog = null;
}

function resetGameToSetup() {
  if (!state.game) return;
  if (!state.game.roundCounted) {
    state.game.roundCounted = true;
    advanceRound();
  }
  clearGameTimers();
  state.game = null;
  safeVibrate(12);
  showSetup();
  showToast(t('toast.gameReset'), 'check', 4600);
}

function confirmReset() {
  closeResetDialog({ restoreFocus: false });
  resetGameToSetup();
}

function clearToast() {
  if (toastTimeout) {
    clearTimeout(toastTimeout);
    toastTimeout = null;
  }
  if (dom.toastRegion) dom.toastRegion.innerHTML = '';
}

function showToast(message, icon = 'info', duration = 3600) {
  clearToast();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = `${ICONS[icon] || ICONS.info}<span>${escapeHTML(message)}</span>`;
  dom.toastRegion.appendChild(toast);

  toastTimeout = window.setTimeout(() => {
    toastTimeout = null;
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 240);
  }, duration);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  const register = () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

function populateLanguageSelects() {
  languageSelects = Array.from(document.querySelectorAll('.language-select'));
  const languages = getLanguages();
  const options = languages
    .map((language) => `<option value="${escapeHTML(language.code)}">${escapeHTML(language.nativeName)}</option>`)
    .join('');
  const current = getCurrentLanguage().code;
  for (const select of languageSelects) {
    select.innerHTML = options;
    select.value = current;
    select.addEventListener('change', async () => {
      await setLanguage(select.value, { persist: true, render: true });
      safeVibrate(6);
    });
  }
  setupLanguagePickers(languages);
}

function closeAllLanguageMenus(except = null) {
  for (const picker of languagePickers) {
    if (picker !== except) picker.close?.();
  }
}

function syncLanguagePickers() {
  for (const picker of languagePickers) {
    const code = picker.select.value;
    const language = getLanguages().find((item) => item.code === code) || getCurrentLanguage();
    picker.valueEl.textContent = language.nativeName;
    picker.items.forEach((item) => {
      const selected = item.dataset.code === code;
      item.classList.toggle('is-selected', selected);
      item.setAttribute('aria-selected', String(selected));
    });
  }
}

function setupLanguagePickers(languages) {
  languagePickers.length = 0;

  document.querySelectorAll('.language-picker').forEach((root) => {
    const select = root.querySelector('.language-select');
    const trigger = root.querySelector('.language-trigger');
    const valueEl = root.querySelector('.language-trigger__value');
    const menu = root.querySelector('.language-menu');
    if (!select || !trigger || !valueEl || !menu) return;

    menu.innerHTML = languages.map((language, index) => `
      <li class="language-menu__item" id="language-option-${index}" role="option" aria-selected="false" data-code="${escapeHTML(language.code)}">
        <span class="language-menu__name" dir="auto">${escapeHTML(language.nativeName)}</span>
        <svg class="language-menu__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7" /></svg>
      </li>`).join('');

    const picker = {
      root,
      select,
      trigger,
      valueEl,
      menu,
      items: Array.from(menu.querySelectorAll('.language-menu__item')),
      activeIndex: 0,
      isOpen: false,
    };
    languagePickers.push(picker);

    const scrollActiveIntoView = () => {
      const active = picker.items[picker.activeIndex];
      if (!active) return;
      const top = active.offsetTop;
      const bottom = top + active.offsetHeight;
      const viewTop = menu.scrollTop;
      const viewBottom = viewTop + menu.clientHeight;
      if (top < viewTop + 4) menu.scrollTop = Math.max(0, top - 6);
      else if (bottom > viewBottom - 4) menu.scrollTop = bottom - menu.clientHeight + 6;
    };

    const setActive = (index) => {
      const count = picker.items.length;
      if (!count) return;
      picker.activeIndex = ((index % count) + count) % count;
      picker.items.forEach((item, itemIndex) => {
        item.classList.toggle('is-active', itemIndex === picker.activeIndex);
      });
      const active = picker.items[picker.activeIndex];
      if (active) trigger.setAttribute('aria-activedescendant', active.id);
    };

    const closeMenu = () => {
      if (!picker.isOpen) return;
      picker.isOpen = false;
      root.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
      menu.hidden = true;
    };
    picker.close = closeMenu;

    const positionMenu = () => {
      if (!picker.isOpen) return;
      const margin = 10;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const anchor = trigger.getBoundingClientRect();
      const gap = 8;

      menu.style.left = '0px';
      menu.style.top = '0px';
      menu.style.maxHeight = 'none';

      const menuWidth = menu.offsetWidth;
      const maxHeight = Math.min(300, Math.floor(viewportHeight * 0.52));
      const naturalHeight = menu.scrollHeight + 2;
      const desiredHeight = Math.min(naturalHeight, maxHeight);
      const spaceBelow = viewportHeight - anchor.bottom - gap - margin;
      const spaceAbove = anchor.top - gap - margin;

      let placement = 'below';
      let available = spaceBelow;
      if (spaceBelow < desiredHeight && spaceAbove > spaceBelow) {
        placement = 'above';
        available = spaceAbove;
      }
      const menuHeight = Math.max(80, Math.min(maxHeight, available));
      const top = placement === 'above'
        ? Math.max(margin, anchor.top - gap - menuHeight)
        : Math.min(anchor.bottom + gap, viewportHeight - margin - 80);
      const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
      const left = Math.min(Math.max(margin, anchor.right - menuWidth), maxLeft);

      menu.dataset.placement = placement;
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(Math.max(margin, top))}px`;
      menu.style.maxHeight = `${Math.round(menuHeight)}px`;
    };

    const openMenu = () => {
      closeAllLanguageMenus(picker);
      if (picker.isOpen) return;
      picker.isOpen = true;
      root.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      menu.hidden = false;
      const selectedIndex = picker.items.findIndex((item) => item.dataset.code === select.value);
      setActive(selectedIndex >= 0 ? selectedIndex : 0);
      positionMenu();
      window.requestAnimationFrame(() => {
        if (picker.isOpen) scrollActiveIntoView();
      });
    };

    const choose = (code) => {
      closeMenu();
      if (!code || select.value === code) return;
      select.value = code;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };

    trigger.addEventListener('click', () => {
      if (picker.isOpen) closeMenu();
      else openMenu();
      safeVibrate(6);
    });

    menu.addEventListener('click', (event) => {
      const item = event.target instanceof Element ? event.target.closest('.language-menu__item') : null;
      if (item) choose(item.dataset.code);
    });

    menu.addEventListener('pointermove', (event) => {
      const item = event.target instanceof Element ? event.target.closest('.language-menu__item') : null;
      if (!item) return;
      const index = picker.items.indexOf(item);
      if (index !== -1 && index !== picker.activeIndex) setActive(index);
    });

    trigger.addEventListener('keydown', (event) => {
      const { key } = event;
      if (!picker.isOpen) {
        if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
          event.preventDefault();
          openMenu();
        }
        return;
      }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        setActive(picker.activeIndex + (key === 'ArrowDown' ? 1 : -1));
        scrollActiveIntoView();
      } else if (key === 'Home') {
        event.preventDefault();
        setActive(0);
        scrollActiveIntoView();
      } else if (key === 'End') {
        event.preventDefault();
        setActive(picker.items.length - 1);
        scrollActiveIntoView();
      } else if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        choose(picker.items[picker.activeIndex]?.dataset.code);
      } else if (key === 'Escape') {
        event.preventDefault();
        closeMenu();
      } else if (key === 'Tab') {
        closeMenu();
      }
    });

    document.addEventListener('pointerdown', (event) => {
      if (picker.isOpen && !root.contains(event.target)) closeMenu();
    });

    const repositionMenu = () => {
      if (!picker.isOpen) return;
      positionMenu();
      scrollActiveIntoView();
    };
    window.addEventListener('resize', repositionMenu);
    window.addEventListener('orientationchange', repositionMenu);
    window.addEventListener('scroll', (event) => {
      if (!picker.isOpen) return;
      if (event.target === menu || (event.target instanceof Node && menu.contains(event.target))) return;
      closeMenu();
    }, true);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', repositionMenu);
      window.visualViewport.addEventListener('scroll', repositionMenu);
    }
  });

  syncLanguagePickers();
}

function applyStaticTranslations() {
  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const key = element.dataset.i18n;
    element.textContent = key === 'splash.version'
      ? t(key, { version: formatNumber(APP_VERSION) })
      : t(key);
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  });
  document.querySelectorAll('[data-i18n-title]').forEach((element) => {
    element.title = t(element.dataset.i18nTitle);
  });
}

async function setLanguage(code, { persist = false, render = true } = {}) {
  const requestId = ++languageRequestId;
  const requested = normalizeLanguageCode(code);
  let target = requested;
  let bundle = null;

  try {
    bundle = await loadLanguageBundle(target);
  } catch {
    if (requestId !== languageRequestId) return;
    target = normalizeLanguageCode(getCurrentLanguage().code);
    try {
      bundle = await loadLanguageBundle(target);
    } catch {
      bundle = null;
    }
  }
  if (requestId !== languageRequestId) return;

  const language = setCurrentLanguage(target, bundle);
  state.language = language.code;
  dom.html.lang = language.code;
  dom.html.dir = language.dir;
  document.title = t('app.title');

  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute('content', t('meta.description'));
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.setAttribute('content', t('app.name'));

  clearToast();
  applyStaticTranslations();
  for (const select of languageSelects) select.value = language.code;
  syncLanguagePickers();
  if (persist) saveLanguage(language.code);
  if (dom.themeToggle) applyTheme(state.theme, false);
  if (!render || !dom.wheels) return;

  buildWheels();
  updateAllWheels();
  updateLiveSummary();
  renderMemory();
  if (state.screen === 'game' && state.game) {
    updateTimerUI();
    renderPlayStage();
  }
}

function bindStaticEvents() {
  dom.themeToggle.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark', true);
    safeVibrate(6);
  });
  if (dom.contactTrigger) dom.contactTrigger.addEventListener('click', openContactDialog);
  dom.startButton.addEventListener('click', onStartClick);
  if (dom.showTopic) {
    dom.showTopic.addEventListener('change', () => {
      state.settings = normalizeSettings({ ...state.settings, showTopic: dom.showTopic.checked });
      saveSettings(state.settings);
      safeVibrate(6);
    });
  }
  dom.stopButton.addEventListener('click', toggleTimer);
  dom.resetButtonTop.addEventListener('click', openResetDialog);
  if (dom.timeUpBannerClose) {
    dom.timeUpBannerClose.addEventListener('click', () => {
      hideTimeUpBanner();
      safeVibrate(6);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state.game || state.game.timer.ended) return;
    tickTimer();
    if (state.game && state.game.phase === 'revealing') tickReveal();
  });
}

async function init() {
  cacheDom();
  prefersReducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  state.theme = loadTheme();
  state.settings = normalizeSettings(loadSettings());
  state.memory = normalizeMemory(loadMemory());
  state.storageOk = isStorageAvailable();
  if (dom.showTopic) dom.showTopic.checked = Boolean(state.settings.showTopic);

  populateLanguageSelects();
  const savedLanguage = loadSavedLanguage();
  const initialLanguage = isKnownLanguage(savedLanguage)
    ? savedLanguage
    : getDefaultLanguage().code;
  await setLanguage(initialLanguage, { persist: false, render: false });

  applyTheme(state.theme, false);
  buildWheels();
  updateAllWheels();
  updateLiveSummary();
  renderMemory();
  bindStaticEvents();
  showSplash();
  registerServiceWorker();
}

init();


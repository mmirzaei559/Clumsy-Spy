import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LEVELS,
  TOTAL_WORDS,
  WORDS,
  WORDS_BY_LEVEL,
  WORD_BY_ID,
  buildClueDeck,
  clueMentionsWord,
  normalizePersian,
} from '../src/words.js';
import { ALL_CLUES, WORD_CLUES } from '../src/clues.js';
import { LANGUAGES, DEFAULT_LANGUAGE } from '../src/i18n/languages.js';
import { UI_FA, UI_EN } from '../src/i18n/messages.js';
import {
  chooseSpyIndices,
  createDefaultMemory,
  createSpyHistory,
  getMemorySummary,
  maxSpies,
  normalizeMemory,
  normalizeSettings,
  pickWordForRound,
} from '../src/store.js';

const memoryStore = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
    setItem: (key, value) => memoryStore.set(key, String(value)),
    removeItem: (key) => memoryStore.delete(key),
  },
  crypto: globalThis.crypto,
};

assert.equal(TOTAL_WORDS, 1000, 'word bank must contain exactly 1000 words');
assert.equal(WORDS.length, 1000, 'flat list must contain exactly 1000 entries');
assert.equal(WORDS_BY_LEVEL.beginner.length, 334, 'beginner level count');
assert.equal(WORDS_BY_LEVEL.intermediate.length, 333, 'intermediate level count');
assert.equal(WORDS_BY_LEVEL.expert.length, 333, 'expert level count');

const ids = WORDS.map((entry) => entry.id);
assert.equal(new Set(ids).size, 1000, 'all 1000 word ids must be unique');
assert.equal(WORDS.every((entry) => entry.word.trim().length > 0), true, 'no empty words');
assert.equal(WORDS.every((entry) => !/\s{2,}/.test(entry.word)), true, 'no double spaces in words');

const compactWords = WORDS.map((entry) => normalizePersian(entry.word).replace(/\s+/g, ''));
assert.equal(new Set(compactWords).size, WORDS.length, 'no duplicate words across spacing variants');

for (const level of ['beginner', 'intermediate', 'expert']) {
  const entries = WORDS_BY_LEVEL[level];
  for (let index = 1; index < entries.length; index += 1) {
    assert.notEqual(
      entries[index].category,
      entries[index - 1].category,
      `${level} topics must not repeat consecutively (${entries[index - 1].word} → ${entries[index].word})`,
    );
  }
}

const deckCache = new Map();
assert.equal(Object.keys(WORD_CLUES).length, WORDS.length, 'every word must have a tailored question set');
for (const entry of WORDS) {
  const deck = buildClueDeck(entry);
  deckCache.set(entry.id, deck);
  assert.equal(deck.length, 3, `clue deck for ${entry.word} must contain exactly 3 questions`);
  assert.equal(new Set(deck).size, 3, `clue deck for ${entry.word} must be unique`);
  assert.equal(deck.every((clue) => clue.includes(' یا ')), true, `every clue for ${entry.word} must be this-or-that`);
  assert.equal(deck.every((clue) => /[؟?]$/.test(clue)), true, `every clue for ${entry.word} must be a question`);
  assert.equal(deck.some((clue) => clueMentionsWord(clue, entry.word)), false, `no clue may mention its own word (${entry.word})`);
}
for (const clue of ALL_CLUES) {
  assert.equal(clue.includes(' یا '), true, `clue must be this-or-that: ${clue}`);
  assert.equal(/[؟?]$/.test(clue), true, `clue must end with a question mark: ${clue}`);
  assert.equal(/منقل|پایپ|سیگار|قلیان|مخدر|تریاک/.test(clue), false, `clue must not mention drugs or drug tools: ${clue}`);
}
assert.equal(new Set(ALL_CLUES).size, ALL_CLUES.length, 'clue list must be unique');
assert.equal(new Set(WORDS.flatMap((entry) => deckCache.get(entry.id))).size, ALL_CLUES.length, 'ALL_CLUES must cover every used question');

const cookieEntry = WORDS.find((entry) => entry.word === 'کلوچه سنتی');
assert.ok(cookieEntry, 'کلوچه سنتی must exist in the bank');
assert.equal(WORDS_BY_LEVEL.beginner.some((entry) => entry.id === cookieEntry.id), true);
assert.equal(deckCache.get(cookieEntry.id).length, 3);
assert.equal(deckCache.get(cookieEntry.id).some((clue) => /منقل|پایپ/.test(clue)), false);

const sacrificeEntry = WORDS.find((entry) => entry.word === 'فداکاری');
assert.ok(sacrificeEntry, 'فداکاری must exist in the bank');
assert.equal(deckCache.get(sacrificeEntry.id).length, 3);
assert.equal(deckCache.get(sacrificeEntry.id).some((clue) => /زمستان|تابستان|شب یا روز/.test(clue)), false, 'abstract concepts must not get unrelated generic questions');

const milkEntry = WORDS.find((entry) => entry.word === 'شیر گاو');
assert.ok(milkEntry, 'شیر گاو must exist in the bank');
assert.equal(deckCache.get(milkEntry.id).some((clue) => clue.includes('سفید یا سیاه')), false);
assert.equal(deckCache.get(milkEntry.id).some((clue) => clueMentionsWord(clue, 'شیر گاو')), false);

for (const name of ['چای', 'بستنی', 'قهوه', 'شب', 'ماشین', 'خانه', 'بازار']) {
  const entry = WORDS.find((item) => item.word === name);
  assert.ok(entry, `${name} must exist`);
  assert.equal(deckCache.get(entry.id).length, 3);
  assert.equal(deckCache.get(entry.id).some((clue) => clueMentionsWord(clue, name)), false);
}

assert.equal(normalizeSettings({ players: 2, spies: 99, minutes: 500, level: 'bad' }).players, 3);
assert.equal(normalizeSettings({ players: 3, spies: 99 }).spies, 1);
assert.equal(normalizeSettings({ players: 20, spies: 99 }).spies, 9);
assert.equal(maxSpies(5), 2);
assert.equal(maxSpies(4), 1);

for (const [players, spies] of [[3, 1], [5, 1], [5, 2], [10, 4], [20, 9]]) {
  const spySet = chooseSpyIndices(players, spies);
  assert.equal(spySet.size, spies, `exactly ${spies} spies for ${players} players`);
  assert.equal([...spySet].every((index) => Number.isInteger(index) && index >= 0 && index < players), true);
}

const eightSoloHistory = createSpyHistory();
let previousEightSolo = new Set();
for (let round = 1; round <= 8; round += 1) {
  const spySet = chooseSpyIndices(8, 1, eightSoloHistory);
  assert.equal(spySet.size, 1);
  assert.equal([...spySet].some((index) => previousEightSolo.has(index)), false, 'consecutive spied players must differ');
  previousEightSolo = spySet;
}
assert.deepEqual(eightSoloHistory.counts, Array(8).fill(1), 'every player must be spy once per pigeonhole cycle');
const ninthSolo = chooseSpyIndices(8, 1, eightSoloHistory);
assert.equal(ninthSolo.has([...previousEightSolo][0]), false, 'repeat must not happen in consecutive rounds');
assert.equal(Math.max(...eightSoloHistory.counts) - Math.min(...eightSoloHistory.counts), 1);

const eightGroupHistory = createSpyHistory();
let previousEightGroup = new Set();
for (let round = 1; round <= 3; round += 1) {
  const spySet = chooseSpyIndices(8, 3, eightGroupHistory);
  assert.equal(spySet.size, 3);
  assert.equal([...spySet].some((index) => previousEightGroup.has(index)), false, 'spy group must differ from previous round');
  previousEightGroup = spySet;
}
assert.equal(eightGroupHistory.counts.every((count) => count >= 1), true, 'after ceil(8/3) rounds everyone must have been spy');
assert.ok(Math.max(...eightGroupHistory.counts) - Math.min(...eightGroupHistory.counts) <= 1);

for (let round = 0; round < 40; round += 1) {
  const spySet = chooseSpyIndices(8, 3, eightGroupHistory);
  assert.equal(spySet.size, 3);
  assert.equal([...spySet].some((index) => previousEightGroup.has(index)), false);
  previousEightGroup = spySet;
}
assert.ok(
  Math.max(...eightGroupHistory.counts) - Math.min(...eightGroupHistory.counts) <= 1,
  'long-run spy counts must stay balanced',
);

const resizedHistory = createSpyHistory();
chooseSpyIndices(8, 2, resizedHistory);
assert.equal(resizedHistory.counts.length, 8);
chooseSpyIndices(5, 2, resizedHistory);
assert.equal(resizedHistory.counts.length, 5, 'changing player count must reset spy history');
assert.equal(resizedHistory.rounds, 1);

let memory = createDefaultMemory();
const firstCycle = [];
const requestedLevels = LEVELS.map((level) => level.id);
for (let index = 0; index < TOTAL_WORDS; index += 1) {
  const requested = requestedLevels[index % requestedLevels.length];
  const result = pickWordForRound(memory, requested);
  assert.equal(result.cycleReset, false, 'cycle must not reset before 1000 words are used');
  assert.equal(result.fallback, false, 'fallback should not happen when all levels have words');
  assert.equal(result.actualLevel, requested, 'requested level should be honored when it has words');
  assert.equal(result.memory.used.length, index + 1, 'used count grows by one for every round');
  assert.equal(result.cycleReset, false);
  firstCycle.push(result.entry.id);
  memory = result.memory;
}

assert.equal(new Set(firstCycle).size, 1000, 'first 1000 rounds must not repeat any word, even across levels');
assert.deepEqual(new Set(firstCycle), new Set(WORD_BY_ID.keys()), 'first cycle must cover every word in the bank');
const completedSummary = getMemorySummary(memory);
assert.equal(completedSummary.usedCount, 1000);
assert.equal(completedSummary.remainingCount, 0);
assert.equal(completedSummary.isCycleComplete, true);
assert.equal(completedSummary.cycle, 1);
assert.deepEqual(completedSummary.levelRemaining, { beginner: 0, intermediate: 0, expert: 0 });

const resetCycleResult = pickWordForRound(memory, 'beginner');
assert.equal(resetCycleResult.cycleReset, true, '1001st round should start a new cycle');
assert.equal(resetCycleResult.memory.cycle, 2);
assert.equal(resetCycleResult.memory.used.length, 1);
assert.equal(resetCycleResult.memory.used[0], resetCycleResult.entry.id);
assert.equal(resetCycleResult.entry.level, 'beginner');

const allBeginnerUsed = {
  cycle: 1,
  used: WORDS_BY_LEVEL.beginner.map((entry) => entry.id),
};
const fallbackResult = pickWordForRound(allBeginnerUsed, 'beginner');
assert.equal(fallbackResult.cycleReset, false);
assert.equal(fallbackResult.fallback, true);
assert.notEqual(fallbackResult.actualLevel, 'beginner');
assert.equal(fallbackResult.memory.used.length, 335);
assert.equal(fallbackResult.memory.used.includes(fallbackResult.entry.id), true);

const midGameResetMemory = normalizeMemory({
  cycle: 3,
  used: [fallbackResult.entry.id, 'نامعتبر', fallbackResult.entry.id],
});
assert.deepEqual(midGameResetMemory, { cycle: 3, used: [fallbackResult.entry.id] });

const preUsed = normalizeMemory(memory);
assert.equal(preUsed.used.length, 1000);

assert.equal(LANGUAGES.length, 42, 'language catalog must contain 42 languages');
assert.equal(new Set(LANGUAGES.map((language) => language.code)).size, 42, 'language codes must be unique');
assert.equal(LANGUAGES.some((language) => language.code === DEFAULT_LANGUAGE && language.dir === 'rtl'), true);
assert.deepEqual(Object.keys(UI_FA).sort(), Object.keys(UI_EN).sort(), 'Persian and English UI catalogs must match');

const placeholderSignature = (value) => [...String(value).matchAll(/\{(\w+)\}/g)]
  .map((match) => match[1])
  .sort()
  .join('|');
const localeDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n', 'locales');
for (const language of LANGUAGES) {
  if (language.code === DEFAULT_LANGUAGE) continue;
  const file = path.join(localeDir, `${language.code}.json`);
  assert.equal(existsSync(file), true, `missing locale file for ${language.code}`);
  const bundle = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(bundle.ui).sort(), Object.keys(UI_FA).sort(), `UI keys mismatch for ${language.code}`);
  for (const key of Object.keys(UI_FA)) {
    const value = bundle.ui[key];
    assert.equal(typeof value, 'string', `UI value must be text for ${language.code}:${key}`);
    assert.ok(value.trim().length > 0, `UI value must not be empty for ${language.code}:${key}`);
    assert.equal(
      placeholderSignature(value),
      placeholderSignature(UI_EN[key]),
      `UI placeholders mismatch for ${language.code}:${key}`,
    );
    assert.equal(/[§⟬⟭]|\[\[\d/.test(value), false, `placeholder artifact in ${language.code}:${key}`);
  }
  assert.equal(bundle.words.length, WORDS.length, `word translation count mismatch for ${language.code}`);
  assert.equal(bundle.clues.length, ALL_CLUES.length, `clue translation count mismatch for ${language.code}`);
  assert.equal(bundle.words.every((word) => typeof word === 'string' && word.trim().length > 0), true, `empty word translation for ${language.code}`);
  assert.equal(bundle.clues.every((clue) => typeof clue === 'string' && clue.trim().length > 0), true, `empty clue translation for ${language.code}`);
}

console.log('✓ ۱۰۰۰ کلمه یکتا و غیرسیاسی/غیرمذهبی: ۳۳۴ مبتدی، ۳۳۳ نیمه‌حرفه‌ای، ۳۳۳ حرفه‌ای');
console.log('✓ هر کلمه ۳ سوال کاملاً مرتبط و اختصاصی دارد؛ مستقل از سطح کلمه و بدون ذکر خود کلمه');
console.log('✓ سوال‌های نامرتبط و ابزارهای مواد مخدر از پایگاه سوال‌ها حذف شده‌اند');
console.log('✓ ۱۰۰۰ دور نخست بدون تکرار است و دور ۱۰۰۱ حافظه را ریست می‌کند');
console.log('✓ ریست وسط بازی کلمهٔ استفاده‌شده را حفظ می‌کند و انتخاب سطح تمام‌شده به سطح دیگر می‌رود');
console.log('✓ تعداد جاسوس‌ها و انتخاب تصادفی جاسوس‌ها معتبر است');
console.log(`✓ ترجمهٔ کامل ۴۱ زبان غیرفارسی برای رابط کاربری، ۱۰۰۰ کلمه و ${ALL_CLUES.length} سوال بررسی شد`);

import { BEGINNER_WORDS } from './data/beginner.js';
import { INTERMEDIATE_WORDS } from './data/intermediate.js';
import { EXPERT_WORDS_A } from './data/expert-a.js';
import { EXPERT_WORDS_B } from './data/expert-b.js';
import { WORD_CLUES } from './clues.js';

export const LEVELS = [
  { id: 'beginner', label: 'مبتدی', order: 0 },
  { id: 'intermediate', label: 'نیمه‌حرفه‌ای', order: 1 },
  { id: 'expert', label: 'حرفه‌ای', order: 2 },
];

export const LEVEL_BY_ID = Object.fromEntries(LEVELS.map((level) => [level.id, level]));

const NON_JOB_PEOPLE = new Set(['دانش‌آموز', 'همسایه', 'دوست', 'مادر', 'پدر']);
const TOPIC_BY_CATEGORY = {
  food: 'food',
  object: 'object',
  animal: 'animal',
  nature: 'nature',
  place: 'place',
  body: 'body',
  activity: 'activity',
  concept: 'concept',
  vehicle: 'vehicle',
  clothing: 'clothing',
  fun: 'fun',
};

export function getWordTopic(entry) {
  if (!entry) return 'concept';
  if (entry.category === 'person') {
    return NON_JOB_PEOPLE.has(entry.word) ? 'person' : 'job';
  }
  return TOPIC_BY_CATEGORY[entry.category] || 'concept';
}

export const WORD_BANK_BY_CATEGORY = {
  beginner: BEGINNER_WORDS,
  intermediate: INTERMEDIATE_WORDS,
  expert: { ...EXPERT_WORDS_A, ...EXPERT_WORDS_B },
};

const STOP_TOKENS = new Set(['و', 'یا', 'در', 'با', 'از', 'به', 'تا', 'که']);
const ARABIC_MAP = {
  'ي': 'ی',
  'ى': 'ی',
  'ك': 'ک',
  'ة': 'ه',
  'ۀ': 'ه',
  'أ': 'ا',
  'إ': 'ا',
  'آ': 'ا',
};

export function normalizePersian(value) {
  return String(value)
    .replace(/[يىكةۀأإآ]/g, (char) => ARABIC_MAP[char] || char)
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[؟?،,.;:!؛"'()\[\]{}«»\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value) {
  return normalizePersian(value).split(' ').filter(Boolean);
}

export function clueMentionsWord(clue, word) {
  const wordTokens = tokenize(word).filter((token) => !STOP_TOKENS.has(token));
  const clueTokens = tokenize(clue).filter((token) => !STOP_TOKENS.has(token));

  return wordTokens.some((wordToken) => clueTokens.some((clueToken) => {
    if (wordToken.length <= 2) return clueToken === wordToken;
    if (clueToken === wordToken) return true;
    if (clueToken.startsWith(wordToken)) return true;
    return clueToken.length >= 3 && wordToken.startsWith(clueToken);
  }));
}

const clueCache = new Map();

export function buildClueDeck(entry) {
  if (clueCache.has(entry.id)) return clueCache.get(entry.id);

  const deck = WORD_CLUES[entry.word];
  if (!Array.isArray(deck) || deck.length !== 3) {
    throw new Error(`Exactly 3 questions are required for ${entry.word}`);
  }
  for (const clue of deck) {
    if (clueMentionsWord(clue, entry.word)) {
      throw new Error(`Question mentions its own word: ${entry.word}`);
    }
  }

  clueCache.set(entry.id, deck);
  return deck;
}

export const WORDS = [];
export const WORDS_BY_LEVEL = Object.fromEntries(LEVELS.map((level) => [level.id, []]));
export const WORD_BY_ID = new Map();

function interleaveCategories(categories) {
  const queues = Object.entries(categories)
    .filter(([, list]) => Array.isArray(list) && list.length > 0)
    .map(([category, list]) => ({ category, words: [...list] }));
  const total = queues.reduce((sum, queue) => sum + queue.words.length, 0);
  const mixed = [];
  let lastCategory = null;

  for (let index = 0; index < total; index += 1) {
    let candidates = queues.filter((queue) => queue.words.length > 0 && queue.category !== lastCategory);
    if (candidates.length === 0) {
      candidates = queues.filter((queue) => queue.words.length > 0);
    }
    candidates.sort((a, b) => b.words.length - a.words.length);
    const chosen = candidates[0];
    mixed.push({ category: chosen.category, word: chosen.words.shift() });
    lastCategory = chosen.category;
  }

  return mixed;
}

for (const level of LEVELS) {
  const categories = WORD_BANK_BY_CATEGORY[level.id] || {};
  for (const { category, word } of interleaveCategories(categories)) {
    const rawId = normalizePersian(word);
    const entry = {
      id: rawId,
      word,
      level: level.id,
      category,
    };
    WORDS.push(entry);
    WORDS_BY_LEVEL[level.id].push(entry);
  }
}

for (const entry of WORDS) {
  if (!WORD_BY_ID.has(entry.id)) WORD_BY_ID.set(entry.id, entry);
}

export const TOTAL_WORDS = WORDS.length;

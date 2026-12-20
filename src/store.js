import {
  LEVELS,
  TOTAL_WORDS,
  WORD_BY_ID,
  WORDS_BY_LEVEL,
  normalizePersian,
} from './words.js';

export const STORAGE_KEYS = {
  memory: 'jasoos.memory.v1',
  settings: 'jasoos.settings.v1',
  theme: 'jasoos.theme.v1',
  language: 'jasoos.lang.v1',
};

export const LIMITS = {
  minPlayers: 3,
  maxPlayers: 20,
  minMinutes: 1,
  maxMinutes: 20,
};

export const DEFAULT_SETTINGS = {
  players: 5,
  spies: 1,
  level: 'intermediate',
  minutes: 5,
  showTopic: false,
};

const VALID_LEVELS = new Set(LEVELS.map((level) => level.id));

export function maxSpies(players) {
  return Math.max(1, Math.floor((players - 1) / 2));
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function normalizeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const players = clampInt(source.players, LIMITS.minPlayers, LIMITS.maxPlayers, DEFAULT_SETTINGS.players);
  const spies = clampInt(source.spies, 1, maxSpies(players), DEFAULT_SETTINGS.spies);
  const minutes = clampInt(source.minutes, LIMITS.minMinutes, LIMITS.maxMinutes, DEFAULT_SETTINGS.minutes);
  const level = VALID_LEVELS.has(source.level) ? source.level : DEFAULT_SETTINGS.level;
  const showTopic = typeof source.showTopic === 'boolean' ? source.showTopic : DEFAULT_SETTINGS.showTopic;
  return { players, spies, level, minutes, showTopic };
}

function readJson(key) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadSettings() {
  return normalizeSettings(readJson(STORAGE_KEYS.settings));
}

export function saveSettings(settings) {
  return writeJson(STORAGE_KEYS.settings, normalizeSettings(settings));
}

export function createDefaultMemory() {
  return { cycle: 1, used: [] };
}

export function normalizeMemory(raw) {
  const memory = createDefaultMemory();
  if (!raw || typeof raw !== 'object') return memory;

  const cycle = Number.isInteger(Number(raw.cycle)) && Number(raw.cycle) > 0
    ? Number(raw.cycle)
    : 1;
  const used = [];
  const seen = new Set();

  if (Array.isArray(raw.used)) {
    for (const item of raw.used) {
      if (typeof item !== 'string') continue;
      const id = normalizePersian(item);
      if (!WORD_BY_ID.has(id) || seen.has(id)) continue;
      seen.add(id);
      used.push(id);
      if (used.length >= TOTAL_WORDS) break;
    }
  }

  memory.cycle = cycle;
  memory.used = used;
  return memory;
}

export function loadMemory() {
  return normalizeMemory(readJson(STORAGE_KEYS.memory));
}

export function saveMemory(memory) {
  return writeJson(STORAGE_KEYS.memory, normalizeMemory(memory));
}

export function loadTheme() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
  }
  try {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
  } catch {
  }
  return 'dark';
}

export function saveTheme(theme) {
  try {
    window.localStorage.setItem(STORAGE_KEYS.theme, theme);
  } catch {
  }
}

export function loadSavedLanguage() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.language);
    if (typeof saved === 'string' && saved) return saved;
  } catch {
  }
  return null;
}

export function saveLanguage(code) {
  try {
    window.localStorage.setItem(STORAGE_KEYS.language, code);
  } catch {
  }
}

export function getMemorySummary(memory) {
  const safeMemory = normalizeMemory(memory);
  const usedSet = new Set(safeMemory.used);
  const usedCount = safeMemory.used.length;
  const remainingCount = Math.max(0, TOTAL_WORDS - usedCount);
  const levelRemaining = Object.fromEntries(
    LEVELS.map((level) => [
      level.id,
      WORDS_BY_LEVEL[level.id].reduce((count, entry) => (usedSet.has(entry.id) ? count : count + 1), 0),
    ]),
  );

  return {
    cycle: safeMemory.cycle,
    usedCount,
    remainingCount,
    total: TOTAL_WORDS,
    progressPercent: TOTAL_WORDS ? (usedCount / TOTAL_WORDS) * 100 : 0,
    levelRemaining,
    isCycleComplete: usedCount >= TOTAL_WORDS,
  };
}

function randomIndex(length) {
  if (length <= 1) return 0;
  try {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      const limit = Math.floor(0x100000000 / length) * length;
      const buffer = new Uint32Array(1);
      for (let attempt = 0; attempt < 12; attempt += 1) {
        window.crypto.getRandomValues(buffer);
        if (buffer[0] < limit) return buffer[0] % length;
      }
    }
  } catch {
  }
  return Math.floor(Math.random() * length);
}

export function createSpyHistory() {
  return { players: 0, spies: 0, rounds: 0, counts: [], previous: [] };
}

function normalizeSpyHistory(raw, players) {
  if (!raw || typeof raw !== 'object' || raw.players !== players) {
    return createSpyHistory();
  }

  const counts = Array.from({ length: players }, (_, index) => {
    const value = Array.isArray(raw.counts) ? Number(raw.counts[index]) : 0;
    return Number.isInteger(value) && value > 0 ? value : 0;
  });
  const seen = new Set();
  const previous = [];
  if (Array.isArray(raw.previous)) {
    for (const item of raw.previous) {
      const index = Number(item);
      if (!Number.isInteger(index) || index < 0 || index >= players || seen.has(index)) continue;
      seen.add(index);
      previous.push(index);
    }
  }
  const rounds = Number.isInteger(Number(raw.rounds)) && Number(raw.rounds) > 0
    ? Number(raw.rounds)
    : 0;

  return {
    players,
    spies: Number.isInteger(Number(raw.spies)) && Number(raw.spies) > 0 ? Number(raw.spies) : 0,
    rounds,
    counts,
    previous,
  };
}

export function chooseSpyIndices(players, spies, history = null) {
  const safePlayers = Math.max(1, Math.floor(Number(players) || 0));
  const count = Math.min(Math.max(1, Math.floor(Number(spies) || 0)), maxSpies(safePlayers));
  const activeHistory = history && typeof history === 'object'
    ? normalizeSpyHistory(history, safePlayers)
    : createSpyHistory();

  const counts = activeHistory.counts.length === safePlayers
    ? [...activeHistory.counts]
    : Array(safePlayers).fill(0);
  const previousSet = new Set(activeHistory.previous);
  let candidates = Array.from({ length: safePlayers }, (_, index) => index)
    .filter((index) => !previousSet.has(index));
  if (candidates.length < count) {
    candidates = Array.from({ length: safePlayers }, (_, index) => index);
  }

  const chosen = [];
  const remaining = [...candidates];
  for (let pick = 0; pick < count; pick += 1) {
    const minCount = Math.min(...remaining.map((index) => counts[index]));
    const pool = remaining.filter((index) => counts[index] === minCount);
    const picked = pool[randomIndex(pool.length)];
    chosen.push(picked);
    counts[picked] += 1;
    remaining.splice(remaining.indexOf(picked), 1);
  }

  const normalized = { ...activeHistory, players: safePlayers, spies: count, counts, previous: chosen };
  normalized.rounds = activeHistory.rounds + 1;
  if (history && typeof history === 'object') Object.assign(history, normalized);
  return new Set(chosen);
}

export function pickWordForRound(memory, requestedLevel) {
  const current = normalizeMemory(memory);
  let cycle = current.cycle;
  let used = [...current.used];
  let cycleReset = false;

  if (used.length >= TOTAL_WORDS) {
    used = [];
    cycle += 1;
    cycleReset = true;
  }

  const usedSet = new Set(used);
  const remainingByLevel = Object.fromEntries(
    LEVELS.map((level) => [
      level.id,
      WORDS_BY_LEVEL[level.id].filter((entry) => !usedSet.has(entry.id)),
    ]),
  );

  let actualLevel = VALID_LEVELS.has(requestedLevel) ? requestedLevel : DEFAULT_SETTINGS.level;
  let fallback = false;

  if (remainingByLevel[actualLevel].length === 0) {
    const candidates = LEVELS.filter((level) => remainingByLevel[level.id].length > 0);
    const candidate = candidates[randomIndex(candidates.length)];
    actualLevel = candidate.id;
    fallback = true;
  }

  const pool = remainingByLevel[actualLevel];
  const entry = pool[randomIndex(pool.length)];
  used.push(entry.id);

  return {
    entry,
    actualLevel,
    requestedLevel,
    fallback,
    cycleReset,
    memory: { cycle, used },
  };
}

export function isStorageAvailable() {
  try {
    const probe = '__jasoos_probe__';
    window.localStorage.setItem(probe, probe);
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

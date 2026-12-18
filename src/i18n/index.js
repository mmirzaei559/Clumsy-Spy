import { LANGUAGES, LANGUAGE_BY_CODE, DEFAULT_LANGUAGE } from './languages.js';
import { UI_FA } from './messages.js';
import { WORDS } from '../words.js';
import { ALL_CLUES } from '../clues.js';

const WORD_INDEX_BY_ID = new Map(WORDS.map((entry, index) => [entry.id, index]));
const CLUE_INDEX = new Map(ALL_CLUES.map((clue, index) => [clue, index]));

const bundles = new Map();
let currentLanguage = LANGUAGE_BY_CODE[DEFAULT_LANGUAGE];
let currentBundle = null;

function resolveLanguage(code) {
  if (typeof code === 'string' && LANGUAGE_BY_CODE[code]) return LANGUAGE_BY_CODE[code];
  const lowered = typeof code === 'string' ? code.toLowerCase() : '';
  const match = LANGUAGES.find((language) => language.code.toLowerCase() === lowered);
  return match || LANGUAGE_BY_CODE[DEFAULT_LANGUAGE];
}

export function getLanguages() {
  return LANGUAGES;
}

export function getDefaultLanguage() {
  return LANGUAGE_BY_CODE[DEFAULT_LANGUAGE];
}

export function getCurrentLanguage() {
  return currentLanguage;
}

export function isRtlLanguage(code = currentLanguage.code) {
  return resolveLanguage(code).dir === 'rtl';
}

export function normalizeLanguageCode(code) {
  return resolveLanguage(code).code;
}

export function isKnownLanguage(code) {
  return typeof code === 'string' && LANGUAGES.some(
    (language) => language.code.toLowerCase() === code.toLowerCase(),
  );
}

export async function loadLanguageBundle(code, { force = false } = {}) {
  const language = resolveLanguage(code);
  if (language.code === DEFAULT_LANGUAGE) return null;
  if (!force && bundles.has(language.code)) return bundles.get(language.code);

  const url = new URL(`./locales/${language.code}.json`, import.meta.url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load locale ${language.code}`);
  const bundle = await response.json();
  bundles.set(language.code, bundle);
  return bundle;
}

export function setCurrentLanguage(code, bundle = null) {
  currentLanguage = resolveLanguage(code);
  currentBundle = currentLanguage.code === DEFAULT_LANGUAGE ? null : bundle;
  return currentLanguage;
}

export function currentBundleForTests() {
  return currentBundle;
}

export function translate(key, vars = null) {
  const template = (currentBundle && currentBundle.ui && currentBundle.ui[key])
    ?? UI_FA[key]
    ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  ));
}

export function formatNumber(value) {
  const text = String(value);
  const digits = currentLanguage.digits;
  if (!digits) return text;
  return text.replace(/\d/g, (digit) => digits[Number(digit)]);
}

export function localizedWord(entry) {
  if (!entry) return '';
  if (currentLanguage.code === DEFAULT_LANGUAGE) return entry.word;
  const index = WORD_INDEX_BY_ID.get(entry.id);
  const translated = index === undefined ? null : currentBundle?.words?.[index];
  return typeof translated === 'string' && translated.trim() ? translated : entry.word;
}

export function localizedClue(clue) {
  if (currentLanguage.code === DEFAULT_LANGUAGE) return clue;
  const index = CLUE_INDEX.get(clue);
  const translated = index === undefined ? null : currentBundle?.clues?.[index];
  return typeof translated === 'string' && translated.trim() ? translated : clue;
}

export function localizedWordText(wordId, fallback = '') {
  if (currentLanguage.code === DEFAULT_LANGUAGE) return fallback || wordId;
  const index = WORD_INDEX_BY_ID.get(wordId);
  const translated = index === undefined ? null : currentBundle?.words?.[index];
  return typeof translated === 'string' && translated.trim() ? translated : (fallback || wordId);
}

export function clearBundleCache() {
  bundles.clear();
}

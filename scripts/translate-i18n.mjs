import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WORDS } from '../src/words.js';
import { ALL_CLUES } from '../src/clues.js';
import { UI_FA, UI_EN } from '../src/i18n/messages.js';
import { LANGUAGES, DEFAULT_LANGUAGE } from '../src/i18n/languages.js';
import { WORD_FIXES, CLUE_FIXES, UI_FIXES } from './i18n-curation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = path.join(root, 'src', 'i18n', 'locales');
mkdirSync(localesDir, { recursive: true });

const cachePath = path.join(os.tmpdir(), 'bumbling-spy-i18n-cache.json');
if (!existsSync(cachePath)) writeFileSync(cachePath, '{}');
const cache = JSON.parse(readFileSync(cachePath, 'utf8'));

const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
  return [key, value];
}));
const onlyLanguages = args.has('lang') ? new Set(args.get('lang').split(',')) : null;
const force = args.get('force') === 'true';

const TARGET_CODE = {
  'zh-Hans': 'zh-CN',
  nb: 'no',
  fil: 'tl',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cacheFor(sourceLang, targetLang) {
  if (!cache[sourceLang]) cache[sourceLang] = {};
  if (!cache[sourceLang][targetLang]) cache[sourceLang][targetLang] = {};
  return cache[sourceLang][targetLang];
}

let saveCounter = 0;
function saveCache() {
  writeFileSync(cachePath, JSON.stringify(cache));
  saveCounter = 0;
}

const PLACEHOLDER_STYLES = [
  (index) => `§§${index}§§`,
  (index) => `[[${index}]]`,
  (index) => `%${index}%`,
  (index) => `⟬${index}⟭`,
];

function protectPlaceholders(text, style) {
  const placeholders = [];
  const protectedText = String(text).replace(/\{(\w+)\}/g, (match, name) => {
    const index = placeholders.length;
    placeholders.push(name);
    return style(index);
  });
  return { protectedText, placeholders };
}

function restorePlaceholders(text, placeholders, style) {
  let result = String(text);
  placeholders.forEach((name, index) => {
    const token = style(index);
    if (!result.includes(token)) {
      throw new Error(`Placeholder ${token} missing in translation: ${result}`);
    }
    result = result.split(token).join(`{${name}}`);
  });
  return result;
}

async function requestBatch(items, sourceLang, targetLang) {
  const tl = TARGET_CODE[targetLang] || targetLang;
  const url = `https://translate.googleapis.com/translate_a/t?client=gtx&sl=${sourceLang}&tl=${tl}&q=${items.map(encodeURIComponent).join('&q=')}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  let list = data;
  if (typeof list === 'string') list = [list];
  if (!Array.isArray(list)) throw new Error('Unexpected translation response');
  list = list.map((item) => {
    if (typeof item === 'string') return item;
    if (Array.isArray(item)) return item.map((part) => (Array.isArray(part) ? part[0] : part)).join('');
    if (item && typeof item === 'object' && typeof item.trans === 'string') return item.trans;
    return String(item ?? '');
  });
  if (list.length !== items.length) throw new Error(`Batch length mismatch ${list.length} != ${items.length}`);
  return list;
}

async function requestSingle(text, sourceLang, targetLang) {
  const tl = TARGET_CODE[targetLang] || targetLang;
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('Unexpected single translation response');
  return data[0].map((part) => part[0]).join('');
}

async function translateChunk(items, sourceLang, targetLang) {
  let lastError;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      return await requestBatch(items, sourceLang, targetLang);
    } catch (error) {
      lastError = error;
      if (items.length > 1 && /Batch length mismatch|Unexpected/.test(String(error.message))) {
        const mid = Math.ceil(items.length / 2);
        const left = await translateChunk(items.slice(0, mid), sourceLang, targetLang);
        const right = await translateChunk(items.slice(mid), sourceLang, targetLang);
        return [...left, ...right];
      }
      await sleep(700 * (attempt + 1) + Math.random() * 300);
    }
  }
  if (items.length === 1) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return [await requestSingle(items[0], sourceLang, targetLang)];
      } catch (error) {
        lastError = error;
        await sleep(1000 * (attempt + 1));
      }
    }
  }
  throw lastError || new Error('Translation failed');
}

async function translateAll(texts, sourceLang, targetLang) {
  const cacheMap = cacheFor(sourceLang, targetLang);
  const results = new Array(texts.length);
  const missing = [];
  const missingIndex = new Map();
  texts.forEach((text, index) => {
    if (!force && typeof cacheMap[text] === 'string' && cacheMap[text].length > 0) {
      results[index] = cacheMap[text];
    } else if (!missingIndex.has(text)) {
      missingIndex.set(text, [index]);
      missing.push(text);
    } else {
      missingIndex.get(text).push(index);
    }
  });

  if (missing.length) {
    let start = 0;
    while (start < missing.length) {
      let end = start;
      let length = 0;
      while (end < missing.length && end - start < 60) {
        const itemLength = encodeURIComponent(missing[end]).length + 3;
        if (end > start && length + itemLength > 3600) break;
        length += itemLength;
        end += 1;
      }
      const batch = missing.slice(start, end);
      const translated = await translateChunk(batch, sourceLang, targetLang);
      for (let offset = 0; offset < batch.length; offset += 1) {
        const source = batch[offset];
        let text = String(translated[offset]).trim();
        if (!text) {
          for (let attempt = 0; attempt < 4 && !text; attempt += 1) {
            try {
              text = String(await requestSingle(source, sourceLang, targetLang)).trim();
            } catch {
              text = '';
            }
            if (!text) await sleep(600 * (attempt + 1));
          }
        }
        if (!text) throw new Error(`Empty translation for ${sourceLang}->${targetLang}: ${source}`);
        cacheMap[source] = text;
        for (const index of missingIndex.get(source)) results[index] = text;
      }
      start = end;
      saveCounter += 1;
      if (saveCounter >= 4) saveCache();
      await sleep(90 + Math.random() * 80);
    }
  }
  saveCache();
  return results;
}

function normalizeWord(value, fallback) {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  text = text.replace(/^(the|a|an)\s+/i, '');
  text = text.replace(/[.;،]+$/g, '').trim();
  if (!text) return fallback;
  return text;
}

function normalizeClue(value, fallback) {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return fallback;
  text = text.replace(/^["'«”]+|["'»”]+$/g, '').trim();
  text = text.charAt(0).toUpperCase() + text.slice(1);
  if (!/[؟?]$/.test(text)) text = text.replace(/[.!،,;:]+$/g, '') + '?';
  return text;
}

function ensureUiTranslations(translations, targetLang) {
  const ui = {};
  Object.entries(translations).forEach(([key, value]) => {
    if (value === undefined || value === null || String(value).trim() === '') {
      throw new Error(`Empty UI translation for ${targetLang}: ${key}`);
    }
    ui[key] = String(value).trim();
  });
  return ui;
}

async function buildEnglish() {
  const wordSources = WORDS.map((entry) => entry.word);
  const clueSources = ALL_CLUES;
  const rawWords = await translateAll(wordSources, 'fa', 'en');
  const rawClues = await translateAll(clueSources, 'fa', 'en');

  const words = wordSources.map((word, index) => {
    if (WORD_FIXES[word]) return WORD_FIXES[word];
    return normalizeWord(rawWords[index], word);
  });
  const clues = clueSources.map((clue, index) => {
    if (CLUE_FIXES[clue]) return CLUE_FIXES[clue];
    return normalizeClue(rawClues[index], clue);
  });
  const ui = ensureUiTranslations(UI_EN, 'en');

  const bundle = { ui, words, clues };
  writeFileSync(path.join(localesDir, 'en.json'), JSON.stringify(bundle));
  return bundle;
}

async function translateWithSegments(source, targetLang) {
  const parts = String(source).split(/(\{\w+\})/g);
  const literalIndexes = [];
  const literalTexts = [];
  parts.forEach((part, index) => {
    if (!/^\{\w+\}$/.test(part) && part.trim()) {
      literalIndexes.push(index);
      literalTexts.push(part.trim());
    }
  });
  const translated = literalTexts.length ? await translateAll(literalTexts, 'en', targetLang) : [];
  const map = new Map();
  literalIndexes.forEach((index, order) => map.set(index, translated[order]));
  let result = '';
  parts.forEach((part, index) => {
    if (/^\{\w+\}$/.test(part)) {
      result += part;
    } else if (map.has(index)) {
      const leading = part.match(/^\s*/)[0];
      const trailing = part.match(/\s*$/)[0];
      result += `${leading}${map.get(index)}${trailing}`;
    } else {
      result += part;
    }
  });
  return result.replace(/\s+/g, ' ').trim();
}

async function translateUi(sourceUi, targetLang) {
  const keys = Object.keys(sourceUi);
  const ui = {};
  let pending = keys.slice();

  for (let styleIndex = 0; styleIndex < PLACEHOLDER_STYLES.length && pending.length; styleIndex += 1) {
    const style = PLACEHOLDER_STYLES[styleIndex];
    const protectedList = [];
    const placeholdersList = [];
    pending.forEach((key) => {
      const { protectedText, placeholders } = protectPlaceholders(sourceUi[key], style);
      protectedList.push(protectedText);
      placeholdersList.push(placeholders);
    });
    const translated = await translateAll(protectedList, 'en', targetLang);
    const stillPending = [];
    pending.forEach((key, index) => {
      try {
        ui[key] = restorePlaceholders(translated[index], placeholdersList[index], style);
      } catch {
        stillPending.push(key);
      }
    });
    pending = stillPending;
  }

  if (pending.length) {
    console.log(`  ${targetLang}: segment fallback for ${pending.join(', ')}`);
    for (const key of pending) {
      ui[key] = await translateWithSegments(sourceUi[key], targetLang);
    }
  }
  return ensureUiTranslations(ui, targetLang);
}

function parseTargets() {
  return LANGUAGES.map((language) => language.code).filter((code) => code !== DEFAULT_LANGUAGE);
}

async function main() {
  const uiFaKeys = Object.keys(UI_FA).sort();
  const uiEnKeys = Object.keys(UI_EN).sort();
  if (JSON.stringify(uiFaKeys) !== JSON.stringify(uiEnKeys)) {
    throw new Error('UI_FA and UI_EN keys do not match');
  }
  const wordSet = new Set(WORDS.map((entry) => entry.word));
  const clueSet = new Set(ALL_CLUES);
  for (const key of Object.keys(WORD_FIXES)) {
    if (!wordSet.has(key)) console.warn(`Unknown WORD_FIXES key: ${key}`);
  }
  for (const key of Object.keys(CLUE_FIXES)) {
    if (!clueSet.has(key)) console.warn(`Unknown CLUE_FIXES key: ${key}`);
  }

  let englishBundle;
  if (!onlyLanguages || onlyLanguages.has('en')) {
    englishBundle = await buildEnglish();
    console.log(`en: ${Object.keys(englishBundle.ui).length} UI, ${englishBundle.words.length} words, ${englishBundle.clues.length} clues`);
  } else {
    englishBundle = JSON.parse(readFileSync(path.join(localesDir, 'en.json'), 'utf8'));
  }

  const targets = parseTargets().filter((code) => code !== 'en');
  for (const code of targets) {
    if (onlyLanguages && !onlyLanguages.has(code)) continue;
    const translatedUi = await translateUi(englishBundle.ui, code);
    const ui = { ...translatedUi, ...(UI_FIXES[code] || {}) };
    const words = await translateAll(englishBundle.words, 'en', code);
    const clues = await translateAll(englishBundle.clues, 'en', code);
    const cleanupWords = words.map((value, index) => {
      const text = String(value).replace(/\s+/g, ' ').trim();
      if (!text) throw new Error(`Empty word translation for ${code} at ${index}`);
      return text;
    });
    const cleanupClues = clues.map((value, index) => {
      const text = String(value).replace(/\s+/g, ' ').trim();
      if (!text) throw new Error(`Empty clue translation for ${code} at ${index}`);
      return text;
    });
    const bundle = { ui, words: cleanupWords, clues: cleanupClues };
    writeFileSync(path.join(localesDir, `${code}.json`), JSON.stringify(bundle));
    saveCache();
    console.log(`${code}: ${Object.keys(ui).length} UI, ${cleanupWords.length} words, ${cleanupClues.length} clues`);
  }
}

main().catch((error) => {
  console.error(error);
  saveCache();
  process.exitCode = 1;
});

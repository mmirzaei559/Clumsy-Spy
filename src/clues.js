import { FOOD_QUESTIONS, FOOD_WORDS } from './clues-data/food.js';
import { OBJECT_QUESTIONS, OBJECT_WORDS } from './clues-data/object.js';
import { ANIMAL_QUESTIONS, ANIMAL_WORDS } from './clues-data/animal.js';
import { PERSON_QUESTIONS, PERSON_WORDS } from './clues-data/person.js';
import { NATURE_QUESTIONS, NATURE_WORDS } from './clues-data/nature.js';
import { PLACE_QUESTIONS, PLACE_WORDS } from './clues-data/place.js';
import { BODY_QUESTIONS, BODY_WORDS } from './clues-data/body.js';
import { CONCEPT_QUESTIONS, CONCEPT_WORDS } from './clues-data/concept.js';
import { ACTIVITY_QUESTIONS, ACTIVITY_WORDS } from './clues-data/activity.js';
import { CLOTHING_QUESTIONS, CLOTHING_WORDS } from './clues-data/clothing.js';
import { FUN_QUESTIONS, FUN_WORDS } from './clues-data/fun.js';
import { VEHICLE_QUESTIONS, VEHICLE_WORDS } from './clues-data/vehicle.js';

const PACKS = [
  { name: 'food', questions: FOOD_QUESTIONS, words: FOOD_WORDS },
  { name: 'object', questions: OBJECT_QUESTIONS, words: OBJECT_WORDS },
  { name: 'animal', questions: ANIMAL_QUESTIONS, words: ANIMAL_WORDS },
  { name: 'person', questions: PERSON_QUESTIONS, words: PERSON_WORDS },
  { name: 'nature', questions: NATURE_QUESTIONS, words: NATURE_WORDS },
  { name: 'place', questions: PLACE_QUESTIONS, words: PLACE_WORDS },
  { name: 'body', questions: BODY_QUESTIONS, words: BODY_WORDS },
  { name: 'concept', questions: CONCEPT_QUESTIONS, words: CONCEPT_WORDS },
  { name: 'activity', questions: ACTIVITY_QUESTIONS, words: ACTIVITY_WORDS },
  { name: 'clothing', questions: CLOTHING_QUESTIONS, words: CLOTHING_WORDS },
  { name: 'fun', questions: FUN_QUESTIONS, words: FUN_WORDS },
  { name: 'vehicle', questions: VEHICLE_QUESTIONS, words: VEHICLE_WORDS },
];

export const WORD_CLUES = {};
const csvWords = new Set();
const allClues = [];
const seenClues = new Set();

for (const pack of PACKS) {
  for (const [word, rawKeys] of Object.entries(pack.words)) {
    if (Object.prototype.hasOwnProperty.call(WORD_CLUES, word)) {
      throw new Error(`Duplicate clue entry for word: ${word}`);
    }
    const keys = rawKeys.trim().split(/\s+/);
    if (keys.length !== 3) {
      throw new Error(`Word "${word}" must have exactly 3 questions, got ${keys.length}`);
    }
    const clues = keys.map((key) => {
      if (!Object.prototype.hasOwnProperty.call(pack.questions, key)) {
        throw new Error(`Unknown question key "${key}" for word "${word}"`);
      }
      return pack.questions[key];
    });
    if (new Set(clues).size !== clues.length) {
      throw new Error(`Duplicate questions for word "${word}"`);
    }
    WORD_CLUES[word] = clues;
    csvWords.add(word);
    for (const clue of clues) {
      if (!seenClues.has(clue)) {
        seenClues.add(clue);
        allClues.push(clue);
      }
    }
  }
}

export const ALL_CLUES = allClues;
export const WORD_CLUE_KEYS = csvWords;

// Ability checks, skill checks and saving throws.

import { rollD20 } from './dice.js';

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export const ABILITY_NAMES = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};

export const SKILLS = {
  acrobatics: 'dex', animal_handling: 'wis', arcana: 'int', athletics: 'str',
  deception: 'cha', history: 'int', insight: 'wis', intimidation: 'cha',
  investigation: 'int', medicine: 'wis', nature: 'int', perception: 'wis',
  performance: 'cha', persuasion: 'cha', religion: 'int', sleight_of_hand: 'dex',
  stealth: 'dex', survival: 'wis',
};

export function abilityMod(score) {
  return Math.floor((score - 10) / 2);
}

export function skillName(key) {
  return key.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/**
 * The bonus a character adds to a roll.
 * kind 'ability' → key is an ability; 'skill' → a skill; 'save' → an ability.
 */
export function checkBonus(character, kind, key) {
  if (kind === 'skill') {
    const ability = SKILLS[key];
    if (!ability) throw new Error(`unknown skill: ${key}`);
    let bonus = abilityMod(character.abilities[ability]);
    if (character.skills.includes(key)) bonus += character.pb;
    if (character.expertise?.includes(key)) bonus += character.pb;
    return bonus;
  }
  if (!ABILITIES.includes(key)) throw new Error(`unknown ability: ${key}`);
  let bonus = abilityMod(character.abilities[key]);
  if (kind === 'save' && character.saves.includes(key)) bonus += character.pb;
  return bonus;
}

export function checkLabel(kind, key) {
  if (kind === 'skill') return `${skillName(key)} check`;
  if (kind === 'save') return `${ABILITY_NAMES[key]} saving throw`;
  return `${ABILITY_NAMES[key]} check`;
}

/** Roll d20 + bonus against a DC. */
export function resolveCheck(dice, { bonus, dc, mode = 'normal' }) {
  const d20 = rollD20(dice, mode);
  const total = d20.natural + bonus;
  return { ...d20, bonus, total, dc, success: total >= dc };
}

// Dice. Everything random in the game goes through a `dice` object with one
// method, d(sides), so tests can script exact outcomes.

import { randomInt } from 'node:crypto';

const MAX_DICE = 40;
const DICE_RE = /^\s*(\d+)\s*d\s*(\d+)\s*([+-]\s*\d+)?\s*$/i;
const FLAT_RE = /^\s*\d+\s*$/;

/** Dice backed by the OS random source. */
export function createDice() {
  return { d: (sides) => randomInt(1, sides + 1) };
}

/** Deterministic dice from a seed (mulberry32). For tests and replays. */
export function seededDice(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { d: (sides) => 1 + Math.floor(next() * sides) };
}

/** Dice that return the given faces in order. Throws when they run out. */
export function scriptedDice(faces) {
  const queue = [...faces];
  return {
    d(sides) {
      if (queue.length === 0) throw new Error(`scripted dice ran out (wanted a d${sides})`);
      const face = queue.shift();
      if (face < 1 || face > sides) throw new Error(`scripted face ${face} is not on a d${sides}`);
      return face;
    },
    remaining: () => queue.length,
  };
}

/** Parse "2d6+3", "1d8" or a flat "5". Returns null when the text is not dice. */
export function parseDice(expr) {
  if (typeof expr !== 'string') return null;
  if (FLAT_RE.test(expr)) return { count: 0, sides: 0, bonus: Number(expr) };
  const m = DICE_RE.exec(expr);
  if (!m) return null;
  const count = Number(m[1]);
  const sides = Number(m[2]);
  const bonus = m[3] ? Number(m[3].replace(/\s/g, '')) : 0;
  if (count < 1 || count > MAX_DICE || sides < 2 || sides > 100) return null;
  return { count, sides, bonus };
}

/**
 * Roll a dice expression. `multiplier` multiplies the number of dice (2 for a
 * critical hit) and leaves the flat bonus alone.
 */
export function rollDice(dice, expr, { multiplier = 1 } = {}) {
  const parsed = parseDice(expr);
  if (!parsed) throw new Error(`not a dice expression: ${expr}`);
  const rolls = [];
  for (let i = 0; i < parsed.count * multiplier; i++) rolls.push(dice.d(parsed.sides));
  const total = Math.max(0, rolls.reduce((sum, r) => sum + r, 0) + parsed.bonus);
  return { expr, rolls, bonus: parsed.bonus, total };
}

/** Roll a d20 with optional advantage or disadvantage. */
export function rollD20(dice, mode = 'normal') {
  const first = dice.d(20);
  if (mode !== 'advantage' && mode !== 'disadvantage') return { rolls: [first], natural: first };
  const second = dice.d(20);
  const natural = mode === 'advantage' ? Math.max(first, second) : Math.min(first, second);
  return { rolls: [first, second], natural };
}

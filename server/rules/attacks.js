// Attack rolls and damage.

import { rollD20, rollDice } from './dice.js';

/**
 * Resolve one attack roll against an Armor Class.
 * A natural 20 always hits and doubles the damage dice; a natural 1 always misses.
 * `extraDice` are added on a hit (Sneak Attack) and are doubled on a crit too.
 */
export function resolveAttack(dice, { toHit, ac, mode = 'normal', damageDice, damageBonus = 0, extraDice = [] }) {
  const d20 = rollD20(dice, mode);
  const total = d20.natural + toHit;
  const crit = d20.natural === 20;
  const hit = crit || (d20.natural !== 1 && total >= ac);
  const result = { ...d20, toHit, total, ac, hit, crit, damage: null };
  if (hit) result.damage = rollDamage(dice, [damageDice, ...extraDice], damageBonus, crit);
  return result;
}

/** Roll several dice expressions as one damage total. */
export function rollDamage(dice, expressions, bonus = 0, crit = false) {
  const parts = expressions.map((expr) => rollDice(dice, expr, { multiplier: crit ? 2 : 1 }));
  const total = Math.max(0, parts.reduce((sum, p) => sum + p.total, 0) + bonus);
  return { parts, bonus, total };
}

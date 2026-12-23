import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDice, rollDice, rollD20, scriptedDice, seededDice } from '../server/rules/dice.js';
import { abilityMod, checkBonus, resolveCheck } from '../server/rules/checks.js';
import { resolveAttack } from '../server/rules/attacks.js';
import { rollDeathSave, failFromDamage, freshDeathState } from '../server/rules/death.js';
import { buildCharacter } from '../server/game/state.js';
import { findPregen, PREGENS } from '../server/rules/data/pregens.js';
import { MONSTERS } from '../server/rules/data/monsters.js';
import { POWERS } from '../server/rules/data/powers.js';

test('parseDice reads dice, bonuses and flat numbers, and rejects the rest', () => {
  assert.deepEqual(parseDice('2d6+3'), { count: 2, sides: 6, bonus: 3 });
  assert.deepEqual(parseDice('1d8'), { count: 1, sides: 8, bonus: 0 });
  assert.deepEqual(parseDice('1d4 - 1'), { count: 1, sides: 4, bonus: -1 });
  assert.deepEqual(parseDice('5'), { count: 0, sides: 0, bonus: 5 });
  for (const bad of ['', 'd6', '0d6', '999d6', '2d1', 'two', null, '2d6+']) assert.equal(parseDice(bad), null, String(bad));
});

test('rollDice sums the faces and the bonus, never below zero', () => {
  assert.equal(rollDice(scriptedDice([3, 4]), '2d6+3').total, 10);
  assert.equal(rollDice(scriptedDice([1]), '1d4-3').total, 0);
  assert.deepEqual(rollDice(scriptedDice([2, 5, 6, 1]), '2d6', { multiplier: 2 }).rolls, [2, 5, 6, 1]);
});

test('advantage keeps the higher d20 and disadvantage the lower', () => {
  assert.equal(rollD20(scriptedDice([4, 17]), 'advantage').natural, 17);
  assert.equal(rollD20(scriptedDice([4, 17]), 'disadvantage').natural, 4);
  assert.deepEqual(rollD20(scriptedDice([9])).rolls, [9]);
});

test('seeded dice repeat and stay on the die', () => {
  const a = seededDice(42);
  const b = seededDice(42);
  for (let i = 0; i < 200; i++) {
    const face = a.d(20);
    assert.equal(face, b.d(20));
    assert.ok(face >= 1 && face <= 20);
  }
});

test('check bonuses add proficiency and expertise where the sheet has them', () => {
  const rogue = buildCharacter(findPregen('rogue'), { id: 'c1', playerId: 'p1', name: 'Mira', description: '' });
  assert.equal(abilityMod(17), 3);
  assert.equal(checkBonus(rogue, 'skill', 'stealth'), 3 + 2 + 2); // Dex, proficiency, expertise
  assert.equal(checkBonus(rogue, 'skill', 'perception'), 1 + 2);
  assert.equal(checkBonus(rogue, 'skill', 'athletics'), -1);
  assert.equal(checkBonus(rogue, 'save', 'dex'), 5);
  assert.equal(checkBonus(rogue, 'save', 'wis'), 1);
  assert.equal(checkBonus(rogue, 'ability', 'int'), 1);
  assert.throws(() => checkBonus(rogue, 'skill', 'juggling'));
});

test('a check succeeds when the total meets the DC', () => {
  assert.equal(resolveCheck(scriptedDice([10]), { bonus: 5, dc: 15 }).success, true);
  assert.equal(resolveCheck(scriptedDice([9]), { bonus: 5, dc: 15 }).success, false);
});

test('attacks: hit on AC, natural 1 misses, natural 20 doubles the dice only', () => {
  const base = { toHit: 5, ac: 15, damageDice: '1d8', damageBonus: 3 };
  const hit = resolveAttack(scriptedDice([10, 6]), base);
  assert.equal(hit.hit, true);
  assert.equal(hit.damage.total, 9);
  assert.equal(resolveAttack(scriptedDice([9]), base).hit, false);
  assert.equal(resolveAttack(scriptedDice([1]), { ...base, ac: 2 }).hit, false);
  const crit = resolveAttack(scriptedDice([20, 4, 5]), { ...base, ac: 30 });
  assert.equal(crit.crit, true);
  assert.equal(crit.damage.total, 4 + 5 + 3);
  const sneak = resolveAttack(scriptedDice([15, 4, 6]), { ...base, extraDice: ['1d6'] });
  assert.equal(sneak.damage.total, 4 + 6 + 3);
});

test('death saves: three successes stabilise, three failures kill, 1 counts twice, 20 revives', () => {
  let d = freshDeathState();
  for (const face of [10, 15, 12]) d = rollDeathSave(scriptedDice([face]), d).death;
  assert.equal(d.stable, true);
  const two = rollDeathSave(scriptedDice([1]), freshDeathState());
  assert.equal(two.death.failures, 2);
  const dead = rollDeathSave(scriptedDice([5]), two.death);
  assert.equal(dead.outcome, 'dead');
  assert.equal(rollDeathSave(scriptedDice([20]), two.death).outcome, 'revived');
});

test('family tone knocks out instead of killing', () => {
  const dying = { successes: 0, failures: 2, stable: false, dead: false };
  const res = rollDeathSave(scriptedDice([3]), dying, { tone: 'family' });
  assert.equal(res.outcome, 'knocked_out');
  assert.equal(res.death.dead, false);
  assert.equal(failFromDamage(dying, { tone: 'family' }).death.dead, false);
  assert.equal(failFromDamage(dying).death.dead, true);
});

test('every pregen, power and monster is well formed', () => {
  assert.equal(PREGENS.length, 4);
  for (const p of PREGENS) {
    for (const id of p.powers) assert.ok(POWERS[id], `${p.classId} power ${id}`);
    for (const a of p.attacks) assert.ok(parseDice(a.dice), `${p.classId} ${a.id}`);
    const c = buildCharacter(p, { id: 'c1', playerId: 'p1', name: 'X', description: '' });
    assert.ok(c.maxHp >= 8 && c.attacks.every((a) => Number.isInteger(a.toHit)));
  }
  for (const power of Object.values(POWERS)) assert.ok(parseDice(power.dice), power.id);
  for (const m of Object.values(MONSTERS)) {
    assert.ok(m.attacks.length > 0 && m.hp > 0 && m.ac > 0, m.id);
    for (const a of m.attacks) assert.ok(parseDice(a.dice), `${m.id} ${a.name}`);
    for (const k of ['str', 'dex', 'con', 'int', 'wis', 'cha']) assert.ok(Number.isInteger(m.saves[k]), `${m.id} ${k}`);
  }
});

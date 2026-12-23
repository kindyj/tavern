import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, GameError } from '../server/game/engine.js';
import { createRoomState } from '../server/game/state.js';
import { publicView } from '../server/game/view.js';
import { scriptedDice } from '../server/rules/dice.js';

function table({ faces = [], tone = 'standard', classes = ['fighter'] } = {}) {
  const state = createRoomState({ roomId: 'test', theme: '', tone });
  const events = [];
  const dice = scriptedDice(faces);
  const game = new Game(state, { dice, emit: (type, data) => events.push({ type, data }) });
  classes.forEach((classId, i) => game.addPlayer({ name: `Hero${i + 1}`, classId, description: '' }));
  game.start('p1');
  game.beginPlay('Test');
  return { state, events, game, dice };
}

test('the lobby seats up to four distinct players and the first is host', () => {
  const state = createRoomState({ roomId: 't', theme: '', tone: 'standard' });
  const game = new Game(state, { dice: scriptedDice([]), emit() {} });
  game.addPlayer({ name: 'Ana', classId: 'fighter', description: '' });
  assert.equal(state.hostId, 'p1');
  assert.throws(() => game.addPlayer({ name: 'ana', classId: 'rogue', description: '' }), GameError);
  assert.throws(() => game.addPlayer({ name: 'Bo', classId: 'bard', description: '' }), GameError);
  assert.throws(() => game.addPlayer({ name: '  ', classId: 'rogue', description: '' }), GameError);
  for (const name of ['Bo', 'Cy', 'Di']) game.addPlayer({ name, classId: 'rogue', description: '' });
  assert.throws(() => game.addPlayer({ name: 'Ed', classId: 'rogue', description: '' }), /full/);
  assert.throws(() => game.start('p2'), /host/);
});

test('a requested check waits for its player and resolves with the server roll', () => {
  const { game, state } = table({ faces: [12] });
  const roll = game.requestCheck({ characterId: 'c1', kind: 'skill', key: 'athletics', dc: 15, reason: 'to climb' });
  assert.equal(state.pendingRolls.length, 1);
  assert.throws(() => game.say('p1', 'I wait'), /dice roll/);
  assert.throws(() => game.resolveRoll(roll.id, 'p9'), GameError);
  const res = game.resolveRoll(roll.id, 'p1');
  assert.equal(res.success, true); // 12 + 3 Str + 2 proficiency = 17
  assert.match(res.text, /17 against DC 15: SUCCESS/);
  assert.equal(state.pendingRolls.length, 0);
  assert.throws(() => game.resolveRoll(roll.id, 'p1'), /no longer/);
});

test('bad tool arguments are refused with a message, not a crash', () => {
  const { game } = table();
  assert.throws(() => game.requestCheck({ characterId: 'c1', kind: 'skill', key: 'juggling', dc: 10 }), GameError);
  assert.throws(() => game.requestCheck({ characterId: 'c1', kind: 'skill', key: 'stealth', dc: 99 }), GameError);
  assert.throws(() => game.requestCheck({ characterId: 'c7', kind: 'skill', key: 'stealth', dc: 10 }), /c1/);
  assert.throws(() => game.startCombat([{ monsterId: 'dragon', name: '', zone: '' }]), /Unknown monster/);
  assert.throws(() => game.requestAttack({ characterId: 'c1', targetId: 'm1', attackId: 'longsword' }), /start_combat/);
  assert.throws(() => game.adjustHp({ targetId: 'c1', kind: 'damage', dice: 'lots' }), /not dice/);
  assert.throws(() => game.endTurn(), GameError);
});

test('a fight runs in initiative order and ends itself when the last enemy dies', () => {
  // Initiative: hero d20 15 (+1), goblin d20 5 (+2). Attack: d20 18 hits AC 15, damage 8+3 kills (10 HP).
  const { game, state } = table({ faces: [15, 5, 18, 8] });
  const text = game.startCombat([{ monsterId: 'goblin_warrior', name: '', zone: 'cave' }]);
  assert.match(text, /Acting now: Hero1/);
  assert.throws(() => game.monsterAttack({ monsterId: 'm2', targetId: 'c1', attackName: 'Scimitar' }), /Hero1's turn/);
  const roll = game.requestAttack({ characterId: 'c1', targetId: 'm2', attackId: 'longsword' });
  assert.throws(() => game.requestAttack({ characterId: 'c1', targetId: 'm2', attackId: 'longsword' }), /already acted/);
  const res = game.resolveRoll(roll.id, 'p1');
  assert.match(res.text, /DEAD/);
  assert.match(res.text, /Combat is over/);
  assert.equal(state.combat, null);
  assert.deepEqual(state.monsters, {});
});

test('turns pass to the enemy and back, one action each', () => {
  // Initiative hero 15, goblin 5. Hero misses (2). Goblin hits (15+4 vs AC 18), damage 4+2.
  const { game, state } = table({ faces: [15, 5, 2, 15, 4] });
  game.startCombat([{ monsterId: 'goblin_warrior', name: 'Snik', zone: 'cave' }]);
  const roll = game.requestAttack({ characterId: 'c1', targetId: 'm2', attackId: 'longsword' });
  assert.match(game.resolveRoll(roll.id, 'p1').text, /MISS/);
  assert.match(game.endTurn().text, /Acting now: Snik \(enemy/);
  assert.throws(() => game.say('p1', 'again!'), /Snik's turn/);
  assert.match(game.monsterAttack({ monsterId: 'm2', targetId: 'c1', attackName: 'Scimitar' }), /HIT/);
  assert.equal(state.characters.c1.hp, 12 - 6);
  assert.throws(() => game.monsterAttack({ monsterId: 'm2', targetId: 'c1', attackName: 'Scimitar' }), /already acted/);
  const next = game.endTurn();
  assert.match(next.text, /Round 2\. Acting now: Hero1/);
  game.say('p1', 'I swing again');
});

test('a lone character dropping to 0 ends the fight as a defeat', () => {
  // Initiative hero 1, ogre 20. Ogre greatclub: 19 hits, 8+8+4 = 20 damage vs 12 HP.
  const { game, state } = table({ faces: [1, 20, 19, 8, 8] });
  game.startCombat([{ monsterId: 'ogre', name: '', zone: 'cave' }]);
  const text = game.monsterAttack({ monsterId: 'm2', targetId: 'c1', attackName: 'Greatclub' });
  assert.match(text, /UNCONSCIOUS/);
  assert.match(text, /EVERY PLAYER CHARACTER IS DOWN/);
  assert.equal(state.partyDown, true);
  assert.equal(state.combat, null);
  assert.equal(game.endAdventure({ outcome: 'defeat', epilogue: 'Dark.' }).startsWith('The adventure is over'), true);
  assert.equal(state.phase, 'ended');
});

test('with two characters, a downed one makes death saves on their turn and wakes after the fight', () => {
  // Initiative: Hero1 20, Hero2 10, goblin 1.
  const { game, state } = table({ classes: ['fighter', 'wizard'], faces: [20, 10, 1] });
  game.startCombat([{ monsterId: 'goblin_warrior', name: '', zone: 'cave' }]);
  state.characters.c2.hp = 1;
  game.adjustHp({ targetId: 'c2', kind: 'damage', dice: '5', reason: 'falling rock' });
  assert.equal(state.characters.c2.hp, 0);
  assert.equal(state.partyDown, false);
  const next = game.endTurn();
  assert.equal(next.deathSaveFor, 'c2');
  const roll = game.requestDeathSave('c2');
  game.dice.d = () => 12;
  assert.equal(game.resolveRoll(roll.id, 'p2').outcome, 'success');
  assert.equal(state.characters.c2.death.successes, 1);
  game.endCombat();
  assert.equal(state.characters.c2.hp, 1);
});

test('spells spend slots, roll saves for the targets and heal', () => {
  // Initiative: cleric 20, wizard 10 + 2, goblins 2 + 2 and 1 + 2.
  const { game, state } = table({ classes: ['cleric', 'wizard'], faces: [20, 10, 2, 1] });
  game.startCombat([
    { monsterId: 'goblin_warrior', name: 'A', zone: 'cave' },
    { monsterId: 'goblin_warrior', name: 'B', zone: 'cave' },
  ]);
  state.characters.c1.hp = 3;
  game.dice.d = () => 4; // every die shows 4
  const heal = game.usePower({ characterId: 'c1', powerId: 'cure_wounds', targetIds: [] });
  assert.match(heal.text, /regains/);
  assert.equal(state.characters.c1.hp, 10); // 3 + 4 + 4 + 3, capped at 10
  assert.equal(state.characters.c1.slots.used, 1);
  game.endTurn();
  // Burning Hands: 3d6 = 12; goblins roll 4 + 2 = 6 vs DC 13 and fail; 10 HP each, both die.
  const burn = game.usePower({ characterId: 'c2', powerId: 'burning_hands', targetIds: ['m3', 'm4'] });
  assert.match(burn.text, /A fails the save/);
  assert.match(burn.text, /Combat is over/);
  assert.equal(state.characters.c2.slots.used, 1);
  assert.throws(() => game.usePower({ characterId: 'c2', powerId: 'cure_wounds', targetIds: [] }), /does not have/);
});

test('a spell with no slots left is refused and costs nothing', () => {
  const { game, state } = table({ classes: ['wizard'] });
  state.characters.c1.slots.used = 2;
  game.dice.d = () => 10;
  game.startCombat([{ monsterId: 'zombie', name: '', zone: 'crypt' }]);
  state.combat.turn = state.combat.order.findIndex((e) => e.id === 'c1');
  assert.throws(() => game.usePower({ characterId: 'c1', powerId: 'magic_missile', targetIds: ['m2'] }), /no spell slots/);
  assert.equal(state.combat.acted, false);
  const bolt = game.usePower({ characterId: 'c1', powerId: 'fire_bolt', targetIds: ['m2'] });
  assert.ok(bolt.roll, 'a cantrip attack waits for the player to roll');
});

test('inventory changes are checked', () => {
  const { game, state } = table();
  game.updateInventory({ characterId: 'c1', item: 'potion of healing', change: -1 });
  assert.equal(state.characters.c1.inventory.some((i) => i.name === 'Potion of Healing'), false);
  assert.throws(() => game.updateInventory({ characterId: 'c1', item: 'Potion of Healing', change: -1 }), GameError);
  game.updateInventory({ characterId: 'c1', item: 'Silver key', change: 1 });
  assert.ok(state.characters.c1.inventory.some((i) => i.name === 'Silver key'));
});

test('the public view hides enemy numbers and shows usage to the host only', () => {
  const { game, state } = table({ classes: ['fighter', 'rogue'], faces: [10, 10, 10] });
  game.startCombat([{ monsterId: 'ogre', name: '', zone: 'cave' }]);
  const usage = { calls: 1, cost: 0.5 };
  const host = publicView(state, { playerId: 'p1', usage });
  const guest = publicView(state, { playerId: 'p2', usage });
  assert.deepEqual(Object.keys(host.enemies[0]).sort(), ['id', 'name', 'status', 'zone']);
  assert.equal(host.usage, usage);
  assert.equal(guest.usage, null);
  assert.equal(JSON.stringify(guest).includes('"maxHp":68'), false);
});

test('the view gives each character its spells by name, cost and description', async () => {
  const { publicView } = await import('../server/game/view.js');
  const { createRoomState } = await import('../server/game/state.js');
  const { Game } = await import('../server/game/engine.js');
  const state = createRoomState({ roomId: 'v', theme: '', tone: 'standard' });
  const game = new Game(state, { dice: { d: () => 10 }, emit() {} });
  game.addPlayer({ name: 'Wiz', classId: 'wizard', description: '' });
  const [wizard] = publicView(state, { playerId: 'p1' }).characters;
  const missile = wizard.powers.find((p) => p.id === 'magic_missile');
  assert.equal(missile.name, 'Magic Missile');
  assert.equal(missile.cost, 'spell slot');
  assert.match(missile.text, /darts/);
  assert.equal(wizard.powers.find((p) => p.id === 'fire_bolt').cost, 'at will');
  assert.deepEqual(state.characters.c1.powers.includes('magic_missile'), true, 'the saved state still holds ids');
});

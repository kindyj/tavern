// A whole adventure, start to finish, through the same Room the server uses:
// real engine, real DM loop, real storage (in memory), scripted DM, seeded dice.

import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/store/db.js';
import { createStore } from '../server/store/store.js';
import { RoomManager } from '../server/room/manager.js';
import { createFakeLlm } from '../server/dm/fake.js';
import { seededDice } from '../server/rules/dice.js';
import { CLIENT } from '../server/net/protocol.js';
import { GameError } from '../server/game/engine.js';

const PRICES = { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5 };

function setup(seed, llm = createFakeLlm()) {
  const store = createStore(openDb(':memory:'));
  const manager = () => new RoomManager({ store, llm, dice: seededDice(seed), prices: PRICES });
  return { store, manager };
}

/** Play whatever the table needs next until the adventure ends. */
async function playOut(room, players, say = () => 'I attack!') {
  for (let step = 0; step < 300 && room.state.phase !== 'ended'; step++) {
    const roll = room.state.pendingRolls[0];
    if (roll) {
      room.intent(roll.playerId, { type: CLIENT.ROLL, rollId: roll.id });
    } else {
      const speaker = players.find((p) => {
        try { room.game.assertCanSpeak(p); return true; } catch { return false; }
      });
      assert.ok(speaker, 'someone must be able to act');
      room.intent(speaker, { type: CLIENT.SAY, text: say(room, speaker) });
    }
    await room.idle();
  }
}

for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
  test(`a solo one-shot plays from lobby to ending (seed ${seed})`, async () => {
    const { manager } = setup(seed);
    const room = manager().create({ theme: 'goblins', tone: 'standard' });
    const { playerId } = room.join({ name: 'Mira', classId: 'rogue', description: 'quick and curious' });
    room.intent(playerId, { type: CLIENT.START });
    await room.idle();
    assert.equal(room.state.phase, 'playing');
    assert.equal(room.state.title, 'The Goblin in the Cellar');

    await playOut(room, [playerId]);

    assert.equal(room.state.phase, 'ended');
    assert.ok(['victory', 'defeat'].includes(room.state.outcome));
    const types = new Set(room.events.map((e) => e.type));
    for (const type of ['joined', 'phase', 'scene', 'narration', 'said', 'roll_requested', 'roll', 'combat', 'turn', 'ended']) {
      assert.ok(types.has(type), `the log has a ${type} event`);
    }
    assert.deepEqual(room.events.map((e) => e.seq), room.events.map((_, i) => i + 1));
    // The conversation the model would see is well formed: every tool call is answered next.
    const messages = room.dm.data.messages;
    messages.forEach((m, i) => {
      if (m.role !== 'assistant') return;
      const calls = m.content.filter((b) => b.type === 'tool_use').map((b) => b.id);
      if (calls.length === 0) return;
      const answered = messages[i + 1].content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id);
      assert.deepEqual(answered, calls);
    });
  });
}

test('a wizard can cast in the fight and the slot is spent', async () => {
  const { manager } = setup(12); // a seed where the wizard lives long enough to cast
  const room = manager().create({ theme: '', tone: 'family' });
  const { playerId } = room.join({ name: 'Orrin', classId: 'wizard', description: '' });
  room.intent(playerId, { type: CLIENT.START });
  await room.idle();
  let cast = false;
  await playOut(room, [playerId], (r) => {
    if (r.state.combat && !cast) { cast = true; return 'I cast Magic Missile at it!'; }
    return 'I throw a Fire Bolt.';
  });
  assert.equal(room.state.phase, 'ended');
  assert.equal(room.state.characters.c1.slots.used, 1);
});

test('two players share a table and take turns', async () => {
  const { manager } = setup(21);
  const room = manager().create({ theme: '', tone: 'standard' });
  const a = room.join({ name: 'Ana', classId: 'fighter', description: '' }).playerId;
  const b = room.join({ name: 'Bo', classId: 'cleric', description: '' }).playerId;
  assert.throws(() => room.intent(b, { type: CLIENT.START }), GameError);
  room.intent(a, { type: CLIENT.START });
  await room.idle();
  await playOut(room, [a, b]);
  assert.equal(room.state.phase, 'ended');
  const speakers = new Set(room.events.filter((e) => e.type === 'said').map((e) => e.data.playerId));
  assert.equal(speakers.size, 2);
});

test('a table survives a restart while a roll is waiting (restart mid-reply is in resilience.test.js)', async () => {
  const { manager, store } = setup(5);
  const first = manager();
  const room = first.create({ theme: '', tone: 'standard' });
  const { playerId, token } = room.join({ name: 'Mira', classId: 'rogue', description: '' });
  room.intent(playerId, { type: CLIENT.START });
  await room.idle();
  room.intent(playerId, { type: CLIENT.SAY, text: 'I listen at the trapdoor.' });
  await room.idle();
  assert.equal(room.state.pendingRolls.length, 1);
  const eventsBefore = room.events.length;

  // A new manager on the same database stands in for a restarted server.
  const reloaded = manager().get(room.id);
  assert.notEqual(reloaded, room);
  assert.equal(reloaded.events.length, eventsBefore);
  assert.equal(reloaded.state.pendingRolls.length, 1);
  assert.equal(store.findSeat(room.id, token), playerId);
  assert.equal(store.findSeat(room.id, 'not-a-token'), null);

  await playOut(reloaded, [playerId]);
  assert.equal(reloaded.state.phase, 'ended');
});

test('a DM failure is shown to the table and Retry carries on', async () => {
  const real = createFakeLlm();
  let failNext = false;
  const flaky = {
    generateOutline: (r) => real.generateOutline(r),
    streamTurn: (r, o) => {
      if (failNext) { failNext = false; return Promise.reject(new Error('network down')); }
      return real.streamTurn(r, o);
    },
  };
  const { manager } = setup(3, flaky);
  const room = manager().create({ theme: '', tone: 'standard' });
  const { playerId } = room.join({ name: 'Mira', classId: 'rogue', description: '' });
  room.intent(playerId, { type: CLIENT.START });
  await room.idle();
  failNext = true;
  room.intent(playerId, { type: CLIENT.SAY, text: 'I listen.' });
  await room.idle();
  assert.equal(room.events.at(-1).type, 'error');
  assert.equal(room.busy, false);
  room.intent(playerId, { type: CLIENT.RETRY });
  await room.idle();
  assert.equal(room.state.pendingRolls.length, 1, 'the DM answered the original message');
});

test('if the adventure cannot be prepared the table returns to the lobby', async () => {
  const broken = { generateOutline: () => Promise.reject(new Error('boom')), streamTurn: () => { throw new Error('unused'); } };
  const { manager } = setup(1, broken);
  const room = manager().create({ theme: '', tone: 'standard' });
  const { playerId } = room.join({ name: 'Mira', classId: 'rogue', description: '' });
  room.intent(playerId, { type: CLIENT.START });
  await room.idle();
  assert.equal(room.state.phase, 'lobby');
  assert.ok(room.events.some((e) => e.type === 'error'));
});

test('clients get a snapshot, then updates, and never the outline', async () => {
  const { manager } = setup(2);
  const room = manager().create({ theme: '', tone: 'standard' });
  const { playerId } = room.join({ name: 'Mira', classId: 'rogue', description: '' });
  const received = [];
  const detach = room.attach({ playerId, send: (m) => received.push(m) });
  room.intent(playerId, { type: CLIENT.START });
  await room.idle();
  assert.equal(received[0].type, 'snapshot');
  assert.ok(received.some((m) => m.type === 'dm_delta'));
  assert.ok(received.some((m) => m.type === 'update' && m.events.some((e) => e.type === 'narration')));
  const wire = JSON.stringify(received);
  assert.equal(wire.includes('tunnelled in after the cheese'), false, 'the villain line of the outline stays hidden');
  assert.equal(received.at(-1).view.players[0].connected, true);
  detach();
  assert.equal(room.view(playerId).players[0].connected, false);
});

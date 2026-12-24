// A short live game against the real model, to confirm the whole loop works
// and to measure what it costs. It spends real money (usually well under a
// dollar): it writes an outline, then plays a fixed number of player turns.
//
//   node scripts/smoke.mjs            12 turns as a Fighter
//   node scripts/smoke.mjs 20 wizard  20 turns as a Wizard
//   node scripts/smoke.mjs 12 fighter standard "goblins raiding a mill"   tone and theme
//
// Needs ANTHROPIC_API_KEY in .env. Nothing is saved: the database is in memory.

import { loadConfig, estimateCost } from '../server/config.js';
import { openDb } from '../server/store/db.js';
import { createStore } from '../server/store/store.js';
import { createDice } from '../server/rules/dice.js';
import { createAnthropicLlm } from '../server/dm/anthropic.js';
import { RoomManager } from '../server/room/manager.js';
import { CLIENT } from '../server/net/protocol.js';

const turns = Number(process.argv[2] ?? 12);
const classId = process.argv[3] ?? 'fighter';
const tone = process.argv[4] ?? 'family';
const theme = process.argv[5] ?? 'a lighthouse whose lamp has gone out';
const config = loadConfig();
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add a key.');
  process.exit(1);
}

const manager = new RoomManager({
  store: createStore(openDb(':memory:')),
  llm: createAnthropicLlm(config),
  dice: createDice(),
  prices: config.prices,
});
const room = manager.create({ theme, tone });
const { playerId } = room.join({ name: 'Brakka', classId, description: 'a cheerful former ferry hand' });

let printed = 0;
function show() {
  for (const e of room.events.slice(printed)) {
    const d = e.data;
    if (e.type === 'narration') console.log(`\nDM: ${d.text}`);
    else if (e.type === 'said') console.log(`\n> ${d.text}`);
    else if (e.type === 'roll') console.log(`   [${d.actor} · ${d.label}: ${d.total} vs ${d.target} → ${d.outcome}]`);
    else if (e.type === 'error') console.log(`   !! ${d.text}`);
    else if (['note', 'damage', 'heal', 'turn', 'combat', 'scene', 'ended', 'phase'].includes(e.type)) console.log(`   (${e.type}: ${JSON.stringify(d)})`);
  }
  printed = room.events.length;
  if (room.state.suggestions?.length) console.log(`   choices: ${room.state.suggestions.join(' | ')}`);
}

// A player who pokes at everything: enough variety to reach checks and a fight.
const LINES = [
  'I look around carefully. What do I notice?',
  'I talk to whoever is nearby and ask what happened.',
  'I head toward the trouble, keeping quiet.',
  'I search for another way in.',
  'I try to force it open.',
  'I go on, weapon ready.',
];

const started = Date.now();
room.intent(playerId, { type: CLIENT.START });
await room.idle();
show();
if (room.state.phase !== 'playing') process.exit(1);
console.log(`\n[outline ready in ${((Date.now() - started) / 1000).toFixed(1)}s: "${room.state.title}"]`);

let said = 0;
let errors = 0;
while (said < turns && room.state.phase === 'playing' && errors < 3) {
  const roll = room.state.pendingRolls[0];
  if (roll) {
    room.intent(playerId, { type: CLIENT.ROLL, rollId: roll.id });
  } else if (room.events.at(-1).type === 'error') {
    errors += 1;
    room.intent(playerId, { type: CLIENT.RETRY });
  } else {
    const text = room.state.combat ? 'I attack the nearest enemy with my best attack.' : LINES[said % LINES.length];
    room.intent(playerId, { type: CLIENT.SAY, text });
    said += 1;
  }
  const before = Date.now();
  await room.idle();
  show();
  console.log(`   [${((Date.now() - before) / 1000).toFixed(1)}s]`);
}

const u = room.dm.data.usage;
const types = new Set(room.events.map((e) => e.type));
console.log('\n──────── result ────────');
console.log(`phase: ${room.state.phase}${room.state.outcome ? ` (${room.state.outcome})` : ''}, player turns: ${said}, errors: ${errors}`);
console.log(`saw a check: ${types.has('roll_requested')}, saw combat: ${types.has('combat')}, scene changes: ${room.events.filter((e) => e.type === 'scene').length}`);
console.log(`model calls: ${u.calls}; tokens in ${u.input}, cached read ${u.cacheRead}, cache write ${u.cacheWrite}, out ${u.output}`);
console.log(`estimated cost: $${estimateCost(u, config.prices).toFixed(3)} (${config.model}, effort ${config.effort})`);
process.exit(errors >= 3 ? 1 : 0);

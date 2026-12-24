// A scripted DM that needs no model. It runs a tiny fixed adventure (a check,
// then a goblin fight, then an ending) by looking at the table state and the
// last tool results. Tests use it to play a whole one-shot, and `npm run demo`
// uses it so the app can be tried without credentials.

import { OPENING_MESSAGE } from './prompt.js';
import { findPower } from '../rules/data/powers.js';

const ZERO_USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

const OUTLINE = {
  title: 'The Goblin in the Cellar',
  hook: 'The innkeeper of the Crooked Lantern hears scratching under the floor and asks for help.',
  villain: 'A hungry goblin who tunnelled in after the cheese.',
  secret: 'The tunnel leads out to the old mill.',
  scenes: [
    { title: 'The Cellar Door', summary: 'A trapdoor behind the bar.', zones: ['taproom', 'cellar stairs'], challenge: 'Listen at the door (Perception DC 10).', enemies: [] },
    { title: 'The Cellar', summary: 'Barrels, cheese and a goblin.', zones: ['cellar'], challenge: 'A fight.', enemies: [{ monster_id: 'goblin_warrior', count: 1 }] },
    { title: 'Quiet Again', summary: 'The innkeeper is grateful.', zones: ['taproom'], challenge: 'None.', enemies: [] },
  ],
  ending: 'The cellar is safe and the innkeeper pours a round.',
};

/** @returns {import('./llm.js').LlmClient} */
export function createFakeLlm() {
  return {
    async generateOutline() {
      return { outline: structuredClone(OUTLINE), usage: ZERO_USAGE };
    },
    async streamTurn({ messages }, { onText, state }) {
      const { text, calls } = decide(messages, state);
      for (const word of text.split(/(?<= )/)) onText(word);
      const content = [];
      if (text) content.push({ type: 'text', text });
      calls.forEach(([name, input], i) => content.push({ type: 'tool_use', id: `fake_${messages.length}_${i}`, name, input }));
      return { content, stop_reason: calls.length > 0 ? 'tool_use' : 'end_turn', usage: ZERO_USAGE };
    },
  };
}

function decide(messages, state) {
  const last = messages.at(-1);
  const results = Array.isArray(last.content) ? last.content.filter((b) => b.type === 'tool_result') : [];
  return results.length > 0 ? afterTools(messages, results, state) : afterPlayer(String(last.content), state);
}

const CHOICES = '\n[choices]\n- I look and listen carefully.\n- I attack the nearest enemy.\n- I call out a greeting.';
// Like the real DM, suggest actions whenever a reply stops to wait for the players.
const reply = (text, ...calls) => ({ text: text && calls.length === 0 ? text + CHOICES : text, calls });
const livingEnemies = (state) => Object.values(state.monsters).filter((m) => !m.dead);
const actor = (state) => {
  const entry = state.combat.order[state.combat.turn];
  return { ...entry, ref: entry.kind === 'pc' ? state.characters[entry.id] : state.monsters[entry.id] };
};

function monsterTurn(now, state) {
  const target = Object.values(state.characters).find((c) => c.hp > 0) ?? Object.values(state.characters).find((c) => !c.death.dead);
  return [
    ['monster_attack', { monster_id: now.id, target_id: target.id, attack_name: now.ref.attacks[0].name, mode: 'normal' }],
    ['end_turn', {}],
  ];
}

function afterPlayer(text, state) {
  if (text.startsWith(OPENING_MESSAGE)) {
    return reply(
      'Rain drums on the shutters of the Crooked Lantern. The innkeeper leans over the bar and points at a trapdoor behind it. "Something is scratching about down there," she whispers. "Would you take a look?"',
      ['set_scene', { index: 1, title: 'The Cellar Door', zones: ['taproom', 'cellar stairs'] }],
    );
  }
  if (text.startsWith('[table]')) {
    const now = state.combat ? actor(state) : null;
    if (now?.kind === 'monster' && !state.combat.acted) return reply(`${now.ref.name} lunges!`, ...monsterTurn(now, state));
    return reply('', ['end_turn', {}]);
  }
  const speakerId = /id (c\d+)\)/.exec(text)?.[1] ?? Object.keys(state.characters)[0];
  const said = text.toLowerCase();

  if (state.combat) {
    const me = state.characters[speakerId];
    const enemies = livingEnemies(state);
    const power = me.powers.map(findPower).find((p) => said.includes(p.name.toLowerCase()));
    if (power) {
      const targets = power.kind === 'heal' ? [] : power.kind === 'save' ? enemies.map((m) => m.id) : [enemies[0].id];
      return reply('', ['use_power', { character_id: me.id, power_id: power.id, target_ids: targets, mode: 'normal' }]);
    }
    if (said.includes('potion')) {
      return reply('You pull the cork with your teeth and drink.',
        ['adjust_hp', { target_id: me.id, kind: 'heal', dice: '2d4+2', damage_type: '', reason: 'Potion of Healing' }],
        ['update_inventory', { character_id: me.id, item: 'Potion of Healing', change: -1 }],
        ['end_turn', {}]);
    }
    return reply('', ['player_attack', {
      character_id: me.id, target_id: enemies[0].id, attack_id: me.attacks[0].id, mode: 'normal', sneak_attack: false,
    }]);
  }

  if (state.scene.index <= 1) {
    return reply('You crouch by the trapdoor and hold your breath.', ['request_check', {
      character_id: speakerId, kind: 'skill', key: 'perception', dc: 10, mode: 'normal', reason: 'to listen at the trapdoor',
    }]);
  }
  if (state.scene.index === 2) {
    const count = Object.keys(state.characters).length > 1 ? 2 : 1;
    return reply(
      'A barrel topples. A goblin with cheese crumbs in its teeth spins round, snarls and draws a notched scimitar!',
      ['start_combat', { enemies: Array.from({ length: count }, () => ({ monster_id: 'goblin_warrior', name: 'Cheese Goblin', zone: 'cellar' })) }],
    );
  }
  return reply('The innkeeper claps her hands as you climb back into the light.', ['end_adventure', {
    outcome: 'victory',
    epilogue: 'The cellar of the Crooked Lantern is quiet again. The innkeeper pours a round on the house and hangs the goblin\'s scimitar over the hearth.',
  }]);
}

function afterTools(messages, results, state) {
  const outcome = results.map((r) => r.content).join(' ');
  const previous = messages.at(-2).content.filter((b) => b.type === 'tool_use').map((b) => b.name);
  const lastTool = previous.at(-1);

  if (state.partyDown) {
    return reply('The lantern gutters out, and the dark closes in.', ['end_adventure', {
      outcome: 'defeat', epilogue: 'The party wakes hours later on the taproom floor, bruised and cheeseless. The goblin is long gone.',
    }]);
  }
  if (results.at(-1).is_error && !state.combat) return reply('The moment passes. What do you do?');

  if (lastTool === 'set_scene') {
    return reply(state.scene.index === 1 ? 'What do you do?' : 'What do you do next?');
  }
  if (lastTool === 'request_check') {
    const heard = outcome.includes('SUCCESS');
    return reply(
      heard
        ? 'You hear it clearly: small claws, a wet chewing, and a voice muttering about cheese. One creature, and it has not noticed you. The stairs lead down into the dark.'
        : 'All you hear is rain. Whatever is down there, you will have to go and see. The stairs lead down into the dark.',
      ['set_scene', { index: 2, title: 'The Cellar', zones: ['cellar'] }],
    );
  }
  if (!state.combat) {
    if (['player_attack', 'use_power', 'adjust_hp', 'update_inventory', 'end_turn', 'monster_attack'].includes(lastTool)) {
      return reply('The last goblin drops its scimitar and the cellar falls silent. A draught blows from a tunnel behind the barrels.',
        ['set_scene', { index: 3, title: 'Quiet Again', zones: ['cellar', 'taproom'] }]);
    }
    return reply('What do you do?');
  }

  // In combat.
  const now = actor(state);
  if (['player_attack', 'use_power'].includes(lastTool)) return reply(outcome.includes('MISS') ? 'Steel whistles through empty air.' : 'A solid blow!', ['end_turn', {}]);
  if (now.kind === 'monster') {
    return reply(`${now.ref.name} lunges!`, ...monsterTurn(now, state));
  }
  return reply(`${now.ref.name}, the goblin is in front of you. What do you do?`);
}

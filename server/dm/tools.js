// The tools the DM model can call, and what each one does. These are the only
// way the model can change the game: each executor is a thin call into the
// engine, so the model never rolls dice or edits a character sheet itself.
//
// An executor returns one of:
//   { result: string }                 finished; the text goes back to the model
//   { result: string, isError: true }  the action is not allowed; the model can adjust
//   { pending: rollId }                a player must press Roll first; resumeTool()
//                                      is called with the outcome when they have

import { GameError } from '../game/engine.js';

const MODE = {
  type: 'string',
  enum: ['normal', 'advantage', 'disadvantage'],
  description: 'Use "normal" unless the fiction clearly earns Advantage or Disadvantage.',
};

// Strict tools: every property is required and nothing extra is accepted, so
// the arguments always match these schemas.
function tool(name, description, properties) {
  return {
    name,
    description,
    strict: true,
    input_schema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
  };
}

export const TOOLS = [
  tool('request_check',
    'Ask a player to roll an ability check, skill check or saving throw for their character. Use whenever the outcome of an action is uncertain and failure would be interesting. The player presses Roll, the server rolls, and you get the result. Do not narrate the outcome before you have it.',
    {
      character_id: { type: 'string', description: 'Character id, such as "c1".' },
      kind: { type: 'string', enum: ['ability', 'skill', 'save'] },
      key: { type: 'string', description: 'For kind "skill": a skill in snake_case (stealth, perception, sleight_of_hand, athletics, persuasion, ...). For "ability" or "save": one of str, dex, con, int, wis, cha.' },
      dc: { type: 'integer', description: 'Difficulty Class: 5 very easy, 10 easy, 15 moderate, 20 hard.' },
      mode: MODE,
      reason: { type: 'string', description: 'A few words the player sees on the Roll button, such as "to slip past the guard".' },
    }),
  tool('player_attack',
    "Resolve a weapon attack by a player character against an enemy, in combat, on that character's turn. The player presses Roll; the server rolls to hit and damage and applies it.",
    {
      character_id: { type: 'string' },
      target_id: { type: 'string', description: 'Enemy id, such as "m3".' },
      attack_id: { type: 'string', description: "One of the character's attack ids from their sheet, such as \"longsword\"." },
      mode: MODE,
      sneak_attack: { type: 'boolean', description: 'True only for a Rogue who has Advantage or an ally next to the target.' },
    }),
  tool('use_power',
    "A player character casts a spell or uses a class feature from their sheet. The server checks and spends the spell slot or use, rolls, and applies damage or healing. Spell attacks wait for the player to press Roll.",
    {
      character_id: { type: 'string' },
      power_id: { type: 'string', description: 'A power id from the character sheet, such as "fire_bolt" or "cure_wounds".' },
      target_ids: { type: 'array', items: { type: 'string' }, description: 'Creature ids. Empty for a power used on oneself. For Magic Missile, one id per dart (repeat an id to stack darts).' },
      mode: MODE,
    }),
  tool('start_combat',
    'Put enemies on the table and roll initiative. Call this as soon as a fight breaks out, before any attack. Calling it during a fight adds reinforcements.',
    {
      enemies: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            monster_id: { type: 'string', description: 'An id from the monster list.' },
            name: { type: 'string', description: 'What the players call it, such as "Scarred Goblin". Empty to use the default name.' },
            zone: { type: 'string', description: 'Where it stands, as a zone name from the scene.' },
          },
          required: ['monster_id', 'name', 'zone'],
          additionalProperties: false,
        },
      },
    }),
  tool('monster_attack',
    "On an enemy's turn, make its one attack against a player character. The server rolls and applies the damage.",
    {
      monster_id: { type: 'string', description: 'The acting enemy id, such as "m3".' },
      target_id: { type: 'string', description: 'A character id.' },
      attack_name: { type: 'string', description: "One of the enemy's attack names." },
      mode: MODE,
    }),
  tool('end_turn',
    "End the current creature's turn in combat and learn who acts next. Call it after every turn, including when a creature does something other than attack.",
    {}),
  tool('end_combat',
    'End the fight early because the enemies flee, surrender or the scene moves on. Not needed when every enemy is dead: the server ends combat itself.',
    {}),
  tool('adjust_hp',
    'Damage or healing from the world rather than an attack: a trap, a fall, a potion, a rest. Works in and out of combat.',
    {
      target_id: { type: 'string' },
      kind: { type: 'string', enum: ['damage', 'heal'] },
      dice: { type: 'string', description: 'Dice such as "2d6", "2d4+2" (a Potion of Healing) or a flat "3".' },
      damage_type: { type: 'string', description: 'Such as "fire" or "bludgeoning". Empty for healing.' },
      reason: { type: 'string', description: 'A few words, such as "dart trap".' },
    }),
  tool('move_creature',
    'Record that a character or enemy has moved to another zone.',
    { creature_id: { type: 'string' }, zone: { type: 'string' } }),
  tool('update_inventory',
    "Add items to a character's inventory or remove them (treasure found, a potion drunk, a torch burned).",
    {
      character_id: { type: 'string' },
      item: { type: 'string' },
      change: { type: 'integer', description: 'Positive to add, negative to remove.' },
    }),
  tool('set_scene',
    'Mark the start of a new scene from the outline and name the places in it. Call it at the opening and each time the party moves to a new location.',
    {
      index: { type: 'integer', description: 'Scene number from the outline, starting at 1.' },
      title: { type: 'string' },
      zones: { type: 'array', items: { type: 'string' }, description: 'Two to five short place names. The party starts in the first.' },
    }),
  tool('end_adventure',
    'Finish the adventure once the story has reached its ending, or when every character is down. After this call, write nothing further.',
    {
      outcome: { type: 'string', enum: ['victory', 'defeat', 'bittersweet'] },
      epilogue: { type: 'string', description: 'Two to four sentences that close the story for the players.' },
    }),
];

const EXECUTORS = {
  request_check: (game, i) => pending(game.requestCheck({
    characterId: i.character_id, kind: i.kind, key: i.key, dc: i.dc, mode: i.mode, reason: i.reason,
  })),
  player_attack: (game, i) => pending(game.requestAttack({
    characterId: i.character_id, targetId: i.target_id, attackId: i.attack_id, mode: i.mode, sneakAttack: i.sneak_attack,
  })),
  use_power: (game, i) => {
    const out = game.usePower({ characterId: i.character_id, powerId: i.power_id, targetIds: i.target_ids ?? [], mode: i.mode });
    return out.roll ? pending(out.roll) : { result: out.text };
  },
  start_combat: (game, i) => ({
    result: game.startCombat((i.enemies ?? []).map((e) => ({ monsterId: e.monster_id, name: e.name, zone: e.zone }))),
  }),
  monster_attack: (game, i) => ({
    result: game.monsterAttack({ monsterId: i.monster_id, targetId: i.target_id, attackName: i.attack_name, mode: i.mode }),
  }),
  end_turn: (game) => advanceTurn(game),
  end_combat: (game) => ({ result: game.endCombat() }),
  adjust_hp: (game, i) => ({
    result: game.adjustHp({ targetId: i.target_id, kind: i.kind, dice: i.dice, damageType: i.damage_type, reason: i.reason }),
  }),
  move_creature: (game, i) => ({ result: game.move({ creatureId: i.creature_id, zone: i.zone }) }),
  update_inventory: (game, i) => ({ result: game.updateInventory({ characterId: i.character_id, item: i.item, change: i.change }) }),
  set_scene: (game, i) => ({ result: game.setScene({ index: i.index, title: i.title, zones: i.zones }) }),
  end_adventure: (game, i) => ({ result: game.endAdventure({ outcome: i.outcome, epilogue: i.epilogue }) }),
};

const pending = (roll) => ({ pending: roll.id });

/** Advance initiative. A dying character's turn is a death save the player rolls. */
function advanceTurn(game) {
  const next = game.endTurn();
  if (next.deathSaveFor) return pending(game.requestDeathSave(next.deathSaveFor));
  return { result: next.text };
}

/**
 * Run one tool call from the model.
 * @param {import('../game/engine.js').Game} game
 * @param {{ id: string, name: string, input: object, notes?: string }} call
 */
export function executeTool(game, call) {
  const executor = EXECUTORS[call.name];
  if (!executor) return { result: `Unknown tool "${call.name}".`, isError: true };
  return guard(() => executor(game, call.input ?? {}));
}

/** Continue a tool call that was waiting on a player's roll. */
export function resumeTool(game, call, rollResult) {
  return guard(() => {
    if (call.name !== 'end_turn') return { result: rollResult.text };
    // A death save was that character's whole turn. Keep its text and move on,
    // unless a natural 20 put them back on their feet.
    call.notes = `${call.notes ?? ''}${rollResult.text} `;
    if (rollResult.outcome === 'revived') {
      return { result: `${call.notes}It is still their turn: describe the moment, then stop and wait for the player.` };
    }
    if (!game.state.combat) return { result: call.notes.trim() };
    const next = advanceTurn(game);
    return next.pending ? next : { ...next, result: `${call.notes}${next.result}` };
  });
}

function guard(run) {
  try {
    return run();
  } catch (err) {
    if (err instanceof GameError) return { result: err.message, isError: true };
    throw err;
  }
}

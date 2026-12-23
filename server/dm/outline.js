// The hidden adventure outline: written once before play starts, kept from the
// players, and given to the DM so the story has a shape and an ending.

import { MONSTERS } from '../rules/data/monsters.js';

export const OUTLINE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'The adventure title, safe to show the players.' },
    hook: { type: 'string', description: 'Why the party is here and what they are asked to do.' },
    villain: { type: 'string', description: 'Who or what is behind the trouble, and what they want.' },
    secret: { type: 'string', description: 'One thing the players can discover that changes how they see the situation.' },
    scenes: {
      type: 'array',
      description: 'Four or five scenes in order. The last is the climax.',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string', description: 'What is here and what can happen, in two or three sentences.' },
          zones: { type: 'array', items: { type: 'string' }, description: 'Two to four short place names within the scene.' },
          challenge: { type: 'string', description: 'The obstacle: a fight, a puzzle, a negotiation, a hazard. Suggest a skill and DC where one applies.' },
          enemies: {
            type: 'array',
            description: 'Enemies for a fight in this scene. Empty when the scene has no fight.',
            items: {
              type: 'object',
              properties: {
                monster_id: { type: 'string' },
                count: { type: 'integer' },
              },
              required: ['monster_id', 'count'],
              additionalProperties: false,
            },
          },
        },
        required: ['title', 'summary', 'zones', 'challenge', 'enemies'],
        additionalProperties: false,
      },
    },
    ending: { type: 'string', description: 'How the story can end well, and how it can end badly.' },
  },
  required: ['title', 'hook', 'villain', 'secret', 'scenes', 'ending'],
  additionalProperties: false,
};

const TONE_BRIEF = {
  family: 'Family table: children may be playing. No gore, no horror, nothing cruel. Peril is light, villains are mischievous or misguided, and defeated foes flee, surrender or are knocked out.',
  standard: 'Standard table: PG-13 fantasy adventure. Danger is real and fights have stakes, without lingering on gore.',
};

export function monsterCatalog() {
  return Object.values(MONSTERS)
    .map((m) => `- ${m.id}: ${m.name}, challenge ${m.cr}, AC ${m.ac}, ${m.hp} HP, attacks: ${m.attacks.map((a) => `${a.name} (${a.toHit >= 0 ? '+' : ''}${a.toHit}, ${a.dice} ${a.damageType})`).join('; ')}`)
    .join('\n');
}

/** The request that asks the model to write an outline for this table. */
export function buildOutlineRequest(state) {
  const party = Object.values(state.characters);
  const size = party.length;
  const system = [
    'You design short tabletop adventures for a fifth edition compatible game. You are writing the hidden outline a dungeon master will run in about an hour: a clear hook, four or five scenes that vary (not every scene is a fight), one secret worth discovering, and an ending.',
    TONE_BRIEF[state.tone],
    `The party is ${size} level 1 character${size === 1 ? '' : 's'}, who are fragile. Use only monsters from the list below, by id. Level 1 fights turn deadly fast, so add up the challenge ratings in each fight: keep ordinary fights at or under ${(size * 0.25).toFixed(2)} in total and the final fight at or under ${(size * 0.5).toFixed(2)}, and never put more than ${Math.max(2, size + 1)} enemies in one fight. Plan one or two fights in the whole adventure; make the other scenes about exploring, talking, sneaking or solving something.`,
    'Use original names and places. Do not use settings, characters or creatures from published campaign worlds.',
    `Monsters available:\n${monsterCatalog()}`,
  ].join('\n\n');
  const prompt = [
    `Theme from the host: ${state.theme || 'surprise me'}`,
    `Party: ${party.map((c) => `${c.name} the ${c.className}${c.description ? ` (${c.description})` : ''}`).join(', ')}.`,
    'Write the outline.',
  ].join('\n');
  return { system, prompt, schema: OUTLINE_SCHEMA };
}

/** Make an outline safe to use: known monsters only, sensible sizes. */
export function normalizeOutline(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.scenes) || raw.scenes.length === 0) {
    throw new Error('the outline came back without scenes');
  }
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  return {
    title: text(raw.title) || 'An Adventure',
    hook: text(raw.hook),
    villain: text(raw.villain),
    secret: text(raw.secret),
    ending: text(raw.ending),
    scenes: raw.scenes.slice(0, 6).map((s) => ({
      title: text(s.title),
      summary: text(s.summary),
      zones: (Array.isArray(s.zones) ? s.zones : []).map(text).filter(Boolean).slice(0, 5),
      challenge: text(s.challenge),
      enemies: (Array.isArray(s.enemies) ? s.enemies : [])
        .filter((e) => MONSTERS[e.monster_id] && Number.isInteger(e.count) && e.count > 0)
        .map((e) => ({ monster_id: e.monster_id, count: Math.min(e.count, 4) })),
    })),
  };
}

export { TONE_BRIEF };

// Construction of a table's state. The state is plain JSON: it is saved as a
// snapshot after every change and must survive JSON.stringify unchanged.

import { abilityMod } from '../rules/checks.js';
import { freshDeathState } from '../rules/death.js';

export const TONES = ['family', 'standard'];
export const MAX_PLAYERS = 4;
export const PROFICIENCY_BONUS = 2; // level 1

export function createRoomState({ roomId, theme, tone }) {
  return {
    roomId,
    phase: 'lobby', // lobby → generating → playing → ended
    theme,
    tone,
    title: null,
    hostId: null,
    players: {},
    characters: {},
    monsters: {},
    combat: null, // { round, order: [{ id, kind, init }], turn, acted }
    scene: { index: 0, title: null, zones: [] },
    pendingRolls: [],
    partyDown: false,
    outcome: null,
    epilogue: null,
    seq: 0, // last event number
    nextId: 1,
  };
}

/** A playable level 1 character built from a pregen. */
export function buildCharacter(pregen, { id, playerId, name, description }) {
  const mod = (ability) => abilityMod(pregen.abilities[ability]);
  const maxHp = pregen.hitDie + mod('con');
  const spellMod = pregen.spellAbility ? mod(pregen.spellAbility) : 0;
  return {
    id,
    playerId,
    name,
    description,
    classId: pregen.classId,
    className: pregen.className,
    level: 1,
    abilities: { ...pregen.abilities },
    pb: PROFICIENCY_BONUS,
    saves: [...pregen.saves],
    skills: [...pregen.skills],
    expertise: [...pregen.expertise],
    ac: pregen.ac,
    acNote: pregen.acNote,
    maxHp,
    hp: maxHp,
    initiative: mod('dex'),
    attacks: pregen.attacks.map((a) => ({
      ...a,
      toHit: mod(a.ability) + PROFICIENCY_BONUS,
      damageBonus: mod(a.ability),
    })),
    powers: [...pregen.powers],
    spellAbility: pregen.spellAbility,
    spellAttack: pregen.spellAbility ? spellMod + PROFICIENCY_BONUS : null,
    spellDc: pregen.spellAbility ? 8 + spellMod + PROFICIENCY_BONUS : null,
    spellMod,
    slots: { max: pregen.slots, used: 0 },
    uses: Object.fromEntries(Object.entries(pregen.uses).map(([k, max]) => [k, { max, used: 0 }])),
    sneakAttack: pregen.sneakAttack,
    features: [...pregen.features],
    inventory: pregen.inventory.map((i) => ({ ...i })),
    zone: null,
    death: freshDeathState(),
  };
}

/** One monster on the table, built from its stat block. */
export function buildMonster(statBlock, { id, name, zone }) {
  return {
    id,
    monsterId: statBlock.id,
    name,
    ac: statBlock.ac,
    maxHp: statBlock.hp,
    hp: statBlock.hp,
    saves: { ...statBlock.saves },
    initiative: statBlock.initiative,
    attacks: statBlock.attacks.map((a) => ({ ...a })),
    zone,
    dead: false,
  };
}

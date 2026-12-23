// Spells and class features a character can use, from SRD 5.2.1, simplified.
//
// kind:
//   'attack' → the caster makes a spell attack roll against one target's AC
//   'save'   → each target makes a saving throw against the caster's spell DC
//   'auto'   → hits without a roll (Magic Missile); one `dice` roll per dart
//   'heal'   → restores Hit Points to one target
// cost:
//   'cantrip'            → free
//   'slot'               → one level 1 spell slot
//   { uses: '<key>' }    → one use from character.uses[key]
// addMod: add the caster's spellcasting modifier to the healing.

export const POWERS = {
  fire_bolt: {
    id: 'fire_bolt', name: 'Fire Bolt', cost: 'cantrip', kind: 'attack',
    dice: '1d10', damageType: 'fire', ranged: true,
    text: 'Hurl a mote of fire at one creature. Spell attack, 1d10 fire damage.',
  },
  sacred_flame: {
    id: 'sacred_flame', name: 'Sacred Flame', cost: 'cantrip', kind: 'save',
    save: 'dex', dice: '1d8', damageType: 'radiant', half: false, maxTargets: 1,
    text: 'Radiance descends on one creature. Dexterity save or 1d8 radiant damage.',
  },
  magic_missile: {
    id: 'magic_missile', name: 'Magic Missile', cost: 'slot', kind: 'auto',
    darts: 3, dice: '1d4+1', damageType: 'force',
    text: 'Three darts that never miss, 1d4+1 force damage each, split among targets as you choose.',
  },
  burning_hands: {
    id: 'burning_hands', name: 'Burning Hands', cost: 'slot', kind: 'save',
    save: 'dex', dice: '3d6', damageType: 'fire', half: true, maxTargets: 6,
    text: 'A cone of flame over creatures close together in front of you. Dexterity save, 3d6 fire damage, half on a success.',
  },
  guiding_bolt: {
    id: 'guiding_bolt', name: 'Guiding Bolt', cost: 'slot', kind: 'attack',
    dice: '4d6', damageType: 'radiant', ranged: true,
    text: 'A bolt of light at one creature. Spell attack, 4d6 radiant damage.',
  },
  cure_wounds: {
    id: 'cure_wounds', name: 'Cure Wounds', cost: 'slot', kind: 'heal',
    dice: '2d8', addMod: true, touch: true,
    text: 'Touch a creature to restore 2d8 + your Wisdom modifier Hit Points.',
  },
  healing_word: {
    id: 'healing_word', name: 'Healing Word', cost: 'slot', kind: 'heal',
    dice: '2d4', addMod: true, touch: false,
    text: 'A word of power restores 2d4 + your Wisdom modifier Hit Points to a creature you can see.',
  },
  second_wind: {
    id: 'second_wind', name: 'Second Wind', cost: { uses: 'second_wind' }, kind: 'heal',
    dice: '1d10+1', addMod: false, selfOnly: true,
    text: 'Catch your breath to restore 1d10 + 1 Hit Points to yourself.',
  },
};

export function findPower(id) {
  return POWERS[id] ?? null;
}

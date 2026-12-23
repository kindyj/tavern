// The four level 1 characters a player can pick. Built on the SRD 5.2.1
// classes, simplified: no subclasses, no weapon mastery, no backgrounds.
//
// `powers` are ids in powers.js. `attacks[].ability` is the ability the attack
// uses for both the attack roll and the damage bonus.

export const PREGENS = [
  {
    classId: 'fighter',
    className: 'Fighter',
    blurb: 'Armoured and hard to put down. Hits reliably with a longsword and can heal themself twice.',
    abilities: { str: 16, dex: 12, con: 15, int: 9, wis: 13, cha: 10 },
    hitDie: 10,
    ac: 18,
    acNote: 'chain mail and shield',
    saves: ['str', 'con'],
    skills: ['athletics', 'intimidation', 'perception', 'survival'],
    expertise: [],
    attacks: [
      { id: 'longsword', name: 'Longsword', ability: 'str', dice: '1d8', damageType: 'slashing', ranged: false },
      { id: 'javelin', name: 'Javelin', ability: 'str', dice: '1d6', damageType: 'piercing', ranged: true },
    ],
    powers: ['second_wind'],
    spellAbility: null,
    slots: 0,
    uses: { second_wind: 2 },
    sneakAttack: null,
    features: ['Second Wind: twice per adventure, heal 1d10 + 1 Hit Points.'],
    inventory: [
      { name: 'Longsword', qty: 1 }, { name: 'Shield', qty: 1 }, { name: 'Chain mail', qty: 1 },
      { name: 'Javelin', qty: 4 }, { name: 'Potion of Healing', qty: 1 },
      { name: 'Torch', qty: 2 }, { name: 'Rope (50 feet)', qty: 1 },
    ],
  },
  {
    classId: 'rogue',
    className: 'Rogue',
    blurb: 'Quiet, quick and clever. Best at sneaking, locks and traps, and hits hard when an enemy is distracted.',
    abilities: { str: 8, dex: 17, con: 14, int: 13, wis: 12, cha: 10 },
    hitDie: 8,
    ac: 14,
    acNote: 'leather armor',
    saves: ['dex', 'int'],
    skills: ['acrobatics', 'deception', 'investigation', 'perception', 'sleight_of_hand', 'stealth'],
    expertise: ['sleight_of_hand', 'stealth'],
    attacks: [
      { id: 'shortsword', name: 'Shortsword', ability: 'dex', dice: '1d6', damageType: 'piercing', ranged: false },
      { id: 'shortbow', name: 'Shortbow', ability: 'dex', dice: '1d6', damageType: 'piercing', ranged: true },
    ],
    powers: [],
    spellAbility: null,
    slots: 0,
    uses: {},
    sneakAttack: '1d6',
    features: [
      'Sneak Attack: once per turn, +1d6 damage when you have Advantage or an ally is next to the target.',
      'Expertise: double proficiency on Stealth and Sleight of Hand.',
    ],
    inventory: [
      { name: 'Shortsword', qty: 1 }, { name: 'Shortbow', qty: 1 }, { name: 'Arrows', qty: 20 },
      { name: 'Leather armor', qty: 1 }, { name: "Thieves' tools", qty: 1 },
      { name: 'Potion of Healing', qty: 1 }, { name: 'Torch', qty: 2 },
    ],
  },
  {
    classId: 'wizard',
    className: 'Wizard',
    blurb: 'Fragile but powerful. Throws fire at will and has two big spells per adventure.',
    abilities: { str: 8, dex: 14, con: 14, int: 17, wis: 12, cha: 10 },
    hitDie: 6,
    ac: 12,
    acNote: 'no armor',
    saves: ['int', 'wis'],
    skills: ['arcana', 'history', 'insight', 'investigation'],
    expertise: [],
    attacks: [
      { id: 'dagger', name: 'Dagger', ability: 'dex', dice: '1d4', damageType: 'piercing', ranged: false },
    ],
    powers: ['fire_bolt', 'magic_missile', 'burning_hands'],
    spellAbility: 'int',
    slots: 2,
    uses: {},
    sneakAttack: null,
    features: ['Minor magic at will: Light (make an object glow) and Mage Hand (a spectral hand that moves small things).'],
    inventory: [
      { name: 'Dagger', qty: 1 }, { name: 'Spellbook', qty: 1 }, { name: 'Arcane focus (wand)', qty: 1 },
      { name: 'Potion of Healing', qty: 1 }, { name: 'Ink and quill', qty: 1 },
    ],
  },
  {
    classId: 'cleric',
    className: 'Cleric',
    blurb: 'The healer. Sturdy in armour, mends wounds and calls down radiant light.',
    abilities: { str: 14, dex: 10, con: 14, int: 10, wis: 16, cha: 12 },
    hitDie: 8,
    ac: 16,
    acNote: 'scale mail and shield',
    saves: ['wis', 'cha'],
    skills: ['insight', 'medicine', 'persuasion', 'religion'],
    expertise: [],
    attacks: [
      { id: 'mace', name: 'Mace', ability: 'str', dice: '1d6', damageType: 'bludgeoning', ranged: false },
    ],
    powers: ['sacred_flame', 'guiding_bolt', 'cure_wounds', 'healing_word'],
    spellAbility: 'wis',
    slots: 2,
    uses: {},
    sneakAttack: null,
    features: ['Minor magic at will: Guidance (a touch of luck for an ally) and Light.'],
    inventory: [
      { name: 'Mace', qty: 1 }, { name: 'Shield', qty: 1 }, { name: 'Scale mail', qty: 1 },
      { name: 'Holy symbol', qty: 1 }, { name: 'Potion of Healing', qty: 1 }, { name: 'Torch', qty: 2 },
    ],
  },
];

export function findPregen(classId) {
  return PREGENS.find((p) => p.classId === classId) ?? null;
}

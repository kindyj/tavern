// Monsters the DM may use, from SRD 5.2.1, simplified: one attack per turn
// (no Multiattack), no special traits, no conditions. `saves` are the
// saving-throw modifiers. `cr` guides how hard an encounter is.

export const MONSTERS = {
  giant_rat: {
    id: 'giant_rat', name: 'Giant Rat', cr: 0.125, ac: 13, hp: 7,
    saves: { str: -2, dex: 5, con: 0, int: -4, wis: 0, cha: -3 }, initiative: 3,
    attacks: [{ name: 'Bite', toHit: 5, dice: '1d4+3', damageType: 'piercing' }],
  },
  bandit: {
    id: 'bandit', name: 'Bandit', cr: 0.125, ac: 12, hp: 11,
    saves: { str: 0, dex: 1, con: 1, int: 0, wis: 0, cha: 0 }, initiative: 1,
    attacks: [
      { name: 'Scimitar', toHit: 3, dice: '1d6+1', damageType: 'slashing' },
      { name: 'Light Crossbow', toHit: 3, dice: '1d8+1', damageType: 'piercing', ranged: true },
    ],
  },
  cultist: {
    id: 'cultist', name: 'Cultist', cr: 0.125, ac: 12, hp: 9,
    saves: { str: 0, dex: 1, con: 0, int: 0, wis: 2, cha: 0 }, initiative: 1,
    attacks: [{ name: 'Ritual Sickle', toHit: 3, dice: '1d4+1', damageType: 'slashing' }],
  },
  goblin_warrior: {
    id: 'goblin_warrior', name: 'Goblin Warrior', cr: 0.25, ac: 15, hp: 10,
    saves: { str: -1, dex: 2, con: 0, int: 0, wis: -1, cha: -1 }, initiative: 2,
    attacks: [
      { name: 'Scimitar', toHit: 4, dice: '1d6+2', damageType: 'slashing' },
      { name: 'Shortbow', toHit: 4, dice: '1d6+2', damageType: 'piercing', ranged: true },
    ],
  },
  skeleton: {
    id: 'skeleton', name: 'Skeleton', cr: 0.25, ac: 14, hp: 13,
    saves: { str: 0, dex: 3, con: 2, int: -2, wis: -1, cha: -3 }, initiative: 3,
    attacks: [
      { name: 'Shortsword', toHit: 5, dice: '1d6+3', damageType: 'piercing' },
      { name: 'Shortbow', toHit: 5, dice: '1d6+3', damageType: 'piercing', ranged: true },
    ],
  },
  zombie: {
    id: 'zombie', name: 'Zombie', cr: 0.25, ac: 8, hp: 15,
    saves: { str: 1, dex: -2, con: 3, int: -4, wis: 0, cha: -3 }, initiative: -2,
    attacks: [{ name: 'Slam', toHit: 3, dice: '1d8+1', damageType: 'bludgeoning' }],
  },
  wolf: {
    id: 'wolf', name: 'Wolf', cr: 0.25, ac: 12, hp: 11,
    saves: { str: 2, dex: 2, con: 1, int: -4, wis: 1, cha: -2 }, initiative: 2,
    attacks: [{ name: 'Bite', toHit: 4, dice: '1d6+2', damageType: 'piercing' }],
  },
  hobgoblin_warrior: {
    id: 'hobgoblin_warrior', name: 'Hobgoblin Warrior', cr: 0.5, ac: 18, hp: 11,
    saves: { str: 1, dex: 1, con: 1, int: 0, wis: 0, cha: -1 }, initiative: 3,
    attacks: [
      { name: 'Longsword', toHit: 3, dice: '2d10+1', damageType: 'slashing' },
      { name: 'Longbow', toHit: 3, dice: '1d8+1', damageType: 'piercing', ranged: true },
    ],
  },
  shadow: {
    id: 'shadow', name: 'Shadow', cr: 0.5, ac: 12, hp: 27,
    saves: { str: -2, dex: 2, con: 1, int: -2, wis: 0, cha: -1 }, initiative: 2,
    attacks: [{ name: 'Draining Swipe', toHit: 4, dice: '1d6+2', damageType: 'necrotic' }],
  },
  worg: {
    id: 'worg', name: 'Worg', cr: 0.5, ac: 13, hp: 26,
    saves: { str: 3, dex: 1, con: 1, int: -2, wis: 0, cha: -1 }, initiative: 1,
    attacks: [{ name: 'Bite', toHit: 5, dice: '1d8+3', damageType: 'piercing' }],
  },
  giant_spider: {
    id: 'giant_spider', name: 'Giant Spider', cr: 1, ac: 14, hp: 26,
    saves: { str: 2, dex: 3, con: 1, int: -4, wis: 0, cha: -3 }, initiative: 3,
    attacks: [{ name: 'Bite', toHit: 5, dice: '1d8+3', damageType: 'piercing' }],
  },
  ghoul: {
    id: 'ghoul', name: 'Ghoul', cr: 1, ac: 12, hp: 22,
    saves: { str: 1, dex: 2, con: 0, int: -2, wis: 0, cha: -2 }, initiative: 2,
    attacks: [
      { name: 'Bite', toHit: 4, dice: '1d6+2', damageType: 'piercing' },
      { name: 'Claw', toHit: 4, dice: '1d4+2', damageType: 'slashing' },
    ],
  },
  bugbear_warrior: {
    id: 'bugbear_warrior', name: 'Bugbear Warrior', cr: 1, ac: 14, hp: 33,
    saves: { str: 2, dex: 2, con: 1, int: -1, wis: 0, cha: -1 }, initiative: 2,
    attacks: [{ name: 'Light Hammer', toHit: 4, dice: '3d4+2', damageType: 'bludgeoning' }],
  },
  bandit_captain: {
    id: 'bandit_captain', name: 'Bandit Captain', cr: 2, ac: 15, hp: 52,
    saves: { str: 4, dex: 5, con: 2, int: 2, wis: 2, cha: 2 }, initiative: 3,
    attacks: [
      { name: 'Scimitar', toHit: 5, dice: '1d6+3', damageType: 'slashing' },
      { name: 'Pistol', toHit: 5, dice: '1d10+3', damageType: 'piercing', ranged: true },
    ],
  },
  ogre: {
    id: 'ogre', name: 'Ogre', cr: 2, ac: 11, hp: 68,
    saves: { str: 4, dex: -1, con: 3, int: -3, wis: -2, cha: -2 }, initiative: -1,
    attacks: [
      { name: 'Greatclub', toHit: 6, dice: '2d8+4', damageType: 'bludgeoning' },
      { name: 'Javelin', toHit: 6, dice: '2d6+4', damageType: 'piercing', ranged: true },
    ],
  },
};

export function findMonster(id) {
  return MONSTERS[id] ?? null;
}

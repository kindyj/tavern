// Death saving throws for a character at 0 Hit Points.

export function freshDeathState() {
  return { successes: 0, failures: 0, stable: false, dead: false };
}

/**
 * Apply one death save. Returns the new death state and what happened.
 * natural 20 → the character regains 1 Hit Point; natural 1 → two failures;
 * 10 or higher → a success; three successes → stable; three failures → dead.
 *
 * In the family tone nobody dies: three failures leave the character knocked
 * out (stable) until the fight ends.
 */
export function rollDeathSave(dice, death, { tone = 'standard' } = {}) {
  const natural = dice.d(20);
  const next = { ...death };
  let outcome;
  if (natural === 20) {
    return { natural, death: freshDeathState(), outcome: 'revived' };
  }
  if (natural >= 10) {
    next.successes += 1;
    outcome = 'success';
  } else {
    next.failures += natural === 1 ? 2 : 1;
    outcome = 'failure';
  }
  return { natural, ...settle(next, tone, outcome) };
}

/** Damage taken while at 0 Hit Points counts as a failed save (two on a crit). */
export function failFromDamage(death, { crit = false, tone = 'standard' } = {}) {
  if (death.dead) return { death, outcome: 'dead' };
  // A stable character who is hit starts dying again.
  const next = { ...death, stable: false, failures: death.failures + (crit ? 2 : 1) };
  return settle(next, tone, 'failure');
}

function settle(death, tone, outcome) {
  if (death.failures >= 3) {
    if (tone === 'family') return { death: { ...death, failures: 3, stable: true }, outcome: 'knocked_out' };
    return { death: { ...death, failures: 3, dead: true }, outcome: 'dead' };
  }
  if (death.successes >= 3) return { death: { ...death, successes: 3, stable: true }, outcome: 'stable' };
  return { death, outcome };
}

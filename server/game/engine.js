// The rules of the table: every change to a room's state goes through a Game
// method. Methods mutate the state, emit log events, and return plain text
// describing the mechanical outcome (that text is what the DM model sees).
//
// A GameError is an action that is not allowed right now. It carries a
// message fit to show a player or to hand back to the DM as a tool error.

import { rollDice } from '../rules/dice.js';
import { checkBonus, checkLabel, resolveCheck, ABILITIES, SKILLS } from '../rules/checks.js';
import { resolveAttack } from '../rules/attacks.js';
import { rollDeathSave, failFromDamage, freshDeathState } from '../rules/death.js';
import { findPregen } from '../rules/data/pregens.js';
import { findMonster } from '../rules/data/monsters.js';
import { findPower } from '../rules/data/powers.js';
import { buildCharacter, buildMonster, MAX_PLAYERS } from './state.js';

export class GameError extends Error {}

const MAX_MONSTERS = 8;
const MAX_NAME = 24;
const MAX_DESCRIPTION = 160;
export const MAX_MESSAGE = 1000;
export const MAX_NOTES = 4000;
const MODES = ['normal', 'advantage', 'disadvantage'];

const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const clean = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export class Game {
  /**
   * @param {object} state  room state (mutated in place)
   * @param {{ dice: { d(sides: number): number }, emit(type: string, data: object): void }} deps
   */
  constructor(state, { dice, emit }) {
    this.state = state;
    this.dice = dice;
    this.emit = emit;
  }

  // ───────────────────────────── lobby ─────────────────────────────

  addPlayer({ name, classId, description }) {
    const s = this.state;
    if (s.phase !== 'lobby') throw new GameError('This game has already started.');
    if (Object.keys(s.players).length >= MAX_PLAYERS) throw new GameError('This table is full.');
    const pregen = findPregen(classId);
    if (!pregen) throw new GameError('Pick one of the four characters.');
    const cleanName = clean(name, MAX_NAME);
    if (!cleanName) throw new GameError('Give your character a name.');
    if (Object.values(s.characters).some((c) => c.name.toLowerCase() === cleanName.toLowerCase())) {
      throw new GameError('Someone at this table already has that name.');
    }
    const n = s.nextId++;
    const player = { id: `p${n}`, name: cleanName, characterId: `c${n}` };
    s.players[player.id] = player;
    s.characters[player.characterId] = buildCharacter(pregen, {
      id: player.characterId,
      playerId: player.id,
      name: cleanName,
      description: clean(description, MAX_DESCRIPTION),
    });
    if (!s.hostId) s.hostId = player.id;
    this.emit('joined', { playerId: player.id, name: cleanName, className: pregen.className });
    return player;
  }

  start(playerId) {
    const s = this.state;
    if (s.phase !== 'lobby') throw new GameError('This game has already started.');
    if (playerId !== s.hostId) throw new GameError('Only the host can start the game.');
    s.phase = 'generating';
    this.emit('phase', { phase: 'generating' });
  }

  beginPlay(title) {
    this.state.phase = 'playing';
    this.state.title = clean(title, 80) || 'An Adventure';
    this.emit('phase', { phase: 'playing', title: this.state.title });
  }

  /** The adventure could not be prepared: back to the lobby so the host can retry. */
  failStart(reason) {
    this.state.phase = 'lobby';
    this.emit('error', { text: reason });
    this.emit('phase', { phase: 'lobby' });
  }

  // ───────────────────────────── players ─────────────────────────────

  /** Throws unless this player may send an action right now. */
  assertCanSpeak(playerId) {
    const s = this.state;
    if (s.phase !== 'playing') throw new GameError('The game is not in play.');
    const character = this.#characterOf(playerId);
    if (character.death.dead) throw new GameError('Your character has died. You can watch the rest.');
    if (s.pendingRolls.length > 0) throw new GameError('Waiting on a dice roll first.');
    if (s.combat) {
      const actor = this.currentActor();
      if (!actor || actor.id !== character.id) {
        throw new GameError(`It is ${actor ? actor.name : 'someone else'}'s turn.`);
      }
    }
  }

  /** Replace a player's private notes. Allowed in every phase; nobody else sees them, the DM included. */
  setNotes(playerId, text) {
    const player = this.state.players[playerId];
    if (!player) throw new GameError('You are not seated at this table.');
    if (typeof text !== 'string') throw new GameError('Notes must be text.');
    // Keep line breaks and tabs; drop other control characters.
    player.notes = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, MAX_NOTES);
  }

  /** The actions the DM last suggested, shown as buttons. They change nothing by themselves. */
  setSuggestions(list) {
    this.state.suggestions = list.map(String);
  }

  say(playerId, text) {
    this.assertCanSpeak(playerId);
    const message = clean(text, MAX_MESSAGE);
    if (!message) throw new GameError('Say what your character does.');
    this.state.suggestions = [];
    const character = this.#characterOf(playerId);
    this.emit('said', { playerId, name: character.name, text: message });
    return `${character.name} (${character.className}, id ${character.id}): ${message}`;
  }

  // ───────────────────────────── player rolls ─────────────────────────────

  requestCheck({ characterId, kind, key, dc, mode = 'normal', reason = '' }) {
    const character = this.#character(characterId);
    if (!['ability', 'skill', 'save'].includes(kind)) throw new GameError(`kind must be ability, skill or save.`);
    if (kind === 'skill' ? !SKILLS[key] : !ABILITIES.includes(key)) {
      throw new GameError(`"${key}" is not a valid ${kind === 'skill' ? 'skill' : 'ability'}.`);
    }
    if (!Number.isInteger(dc) || dc < 1 || dc > 30) throw new GameError('dc must be a whole number from 1 to 30.');
    if (character.death.dead) throw new GameError(`${character.name} is dead.`);
    return this.#addRoll(character, {
      kind: 'check',
      label: checkLabel(kind, key),
      reason: clean(reason, 120),
      params: { kind, key, dc, mode: this.#mode(mode) },
    });
  }

  requestAttack({ characterId, targetId, attackId, mode = 'normal', sneakAttack = false }) {
    const character = this.#character(characterId);
    if (character.hp <= 0) throw new GameError(`${character.name} is unconscious and cannot attack.`);
    this.#assertTurn(character);
    const attack = character.attacks.find((a) => a.id === attackId);
    if (!attack) {
      throw new GameError(`${character.name} has no attack "${attackId}". Options: ${character.attacks.map((a) => a.id).join(', ')}.`);
    }
    const target = this.#livingMonster(targetId);
    this.state.combat.acted = true;
    return this.#addRoll(character, {
      kind: 'attack',
      label: `${attack.name} attack on ${target.name}`,
      reason: '',
      params: { attackId, targetId, mode: this.#mode(mode), sneakAttack: Boolean(sneakAttack) && Boolean(character.sneakAttack) },
    });
  }

  /**
   * A character uses a spell or feature. Returns { roll } when the player must
   * press Roll (a spell attack), otherwise { text } with the full outcome.
   */
  usePower({ characterId, powerId, targetIds = [], mode = 'normal' }) {
    const character = this.#character(characterId);
    const power = findPower(powerId);
    if (!power || !character.powers.includes(powerId)) {
      throw new GameError(`${character.name} does not have "${powerId}". Options: ${character.powers.join(', ') || 'none'}.`);
    }
    if (character.hp <= 0) throw new GameError(`${character.name} is unconscious.`);
    if (this.state.combat) this.#assertTurn(character);
    const targets = (power.selfOnly || (power.kind === 'heal' && targetIds.length === 0) ? [characterId] : targetIds)
      .map((id) => this.#creature(id));
    if (targets.length === 0) throw new GameError(`${power.name} needs at least one target.`);
    for (const t of targets) {
      if (t.kind === 'monster' && t.ref.dead) throw new GameError(`${t.ref.name} is already dead.`);
      if (t.kind === 'pc' && t.ref.death.dead) throw new GameError(`${t.ref.name} is dead.`);
    }
    if (power.kind === 'attack' && targets.length !== 1) throw new GameError(`${power.name} targets exactly one creature.`);
    if (power.kind === 'heal' && targets.length !== 1) throw new GameError(`${power.name} heals exactly one creature.`);
    if (power.kind === 'save' && targets.length > power.maxTargets) {
      throw new GameError(`${power.name} can affect at most ${power.maxTargets} creature(s).`);
    }
    if (power.kind === 'auto' && targets.length > power.darts) {
      throw new GameError(`${power.name} has ${power.darts} darts; name at most that many targets.`);
    }

    const costText = this.#spend(character, power);
    if (this.state.combat) this.state.combat.acted = true;
    const head = `${character.name} uses ${power.name}${costText}.`;

    if (power.kind === 'attack') {
      const target = targets[0].ref;
      const roll = this.#addRoll(character, {
        kind: 'power_attack',
        label: `${power.name} attack on ${target.name}`,
        reason: '',
        params: { powerId, targetId: target.id, mode: this.#mode(mode) },
      });
      return { roll };
    }
    this.emit('note', { text: head });
    if (power.kind === 'heal') {
      const rolled = rollDice(this.dice, power.dice);
      const amount = rolled.total + (power.addMod ? character.spellMod : 0);
      return { text: `${head} ${this.#heal(targets[0].ref, amount)}` };
    }
    if (power.kind === 'auto') {
      const lines = [];
      for (let i = 0; i < power.darts; i++) {
        const target = targets[i % targets.length];
        if (target.kind === 'monster' && target.ref.dead) continue;
        const rolled = rollDice(this.dice, power.dice);
        lines.push(this.#damage(target, rolled.total, { damageType: power.damageType }));
      }
      return { text: `${head} ${lines.join(' ')}${this.#aftermath()}` };
    }
    // kind === 'save'
    const damage = rollDice(this.dice, power.dice);
    const lines = [];
    for (const target of targets) {
      const bonus = target.kind === 'monster' ? target.ref.saves[power.save] : checkBonus(target.ref, 'save', power.save);
      const save = resolveCheck(this.dice, { bonus, dc: character.spellDc });
      this.emit('roll', {
        actor: target.ref.name, label: checkLabel('save', power.save), rolls: save.rolls, natural: save.natural,
        bonus, total: save.total, target: `DC ${save.dc}`, outcome: save.success ? 'success' : 'failure', auto: true,
      });
      const amount = save.success ? (power.half ? Math.floor(damage.total / 2) : 0) : damage.total;
      const saved = `${target.ref.name} ${save.success ? 'succeeds on' : 'fails'} the save (${save.total} vs DC ${save.dc}).`;
      lines.push(amount > 0 ? `${saved} ${this.#damage(target, amount, { damageType: power.damageType })}` : `${saved} No damage.`);
    }
    return { text: `${head} ${lines.join(' ')}${this.#aftermath()}` };
  }

  requestDeathSave(characterId) {
    const character = this.#character(characterId);
    return this.#addRoll(character, { kind: 'death_save', label: 'Death saving throw', reason: '', params: {} });
  }

  /**
   * The player pressed Roll. The server rolls, applies the result and returns
   * { text, ...details } for whoever asked for the roll.
   */
  resolveRoll(rollId, playerId) {
    const s = this.state;
    const index = s.pendingRolls.findIndex((r) => r.id === rollId);
    if (index === -1) throw new GameError('That roll is no longer waiting.');
    const roll = s.pendingRolls[index];
    // The host may roll for a player who is away, so one absence cannot stall the table.
    if (roll.playerId !== playerId && playerId !== s.hostId) throw new GameError('That roll belongs to another player.');
    s.pendingRolls.splice(index, 1);
    const character = s.characters[roll.characterId];
    const p = roll.params;

    if (roll.kind === 'check') {
      const bonus = checkBonus(character, p.kind, p.key);
      const res = resolveCheck(this.dice, { bonus, dc: p.dc, mode: p.mode });
      this.emit('roll', {
        actor: character.name, label: roll.label, rolls: res.rolls, natural: res.natural, bonus,
        total: res.total, target: `DC ${p.dc}`, outcome: res.success ? 'success' : 'failure', rollId,
      });
      return {
        kind: roll.kind, success: res.success,
        text: `${character.name}'s ${roll.label}: rolled ${res.natural} ${signed(bonus)} = ${res.total} against DC ${p.dc}: ${res.success ? 'SUCCESS' : 'FAILURE'}.`,
      };
    }

    if (roll.kind === 'attack' || roll.kind === 'power_attack') {
      const target = s.monsters[p.targetId];
      if (!target || target.dead) return { kind: roll.kind, text: `The target is no longer there; ${character.name}'s attack is wasted.` };
      let spec;
      let name;
      if (roll.kind === 'attack') {
        const attack = character.attacks.find((a) => a.id === p.attackId);
        name = attack.name;
        spec = {
          toHit: attack.toHit, damageDice: attack.dice, damageBonus: attack.damageBonus,
          damageType: attack.damageType, extraDice: p.sneakAttack ? [character.sneakAttack] : [],
        };
      } else {
        const power = findPower(p.powerId);
        name = power.name;
        spec = { toHit: character.spellAttack, damageDice: power.dice, damageBonus: 0, damageType: power.damageType, extraDice: [] };
      }
      const res = resolveAttack(this.dice, { ...spec, ac: target.ac, mode: p.mode });
      this.emit('roll', {
        actor: character.name, label: roll.label, rolls: res.rolls, natural: res.natural, bonus: spec.toHit,
        total: res.total, target: `AC ${target.ac}`, outcome: res.crit ? 'crit' : res.hit ? 'hit' : 'miss', rollId,
      });
      const head = `${character.name}'s ${name} against ${target.name}: rolled ${res.natural} ${signed(spec.toHit)} = ${res.total} against AC ${target.ac}:`;
      if (!res.hit) return { kind: roll.kind, hit: false, text: `${head} MISS.` };
      const sneak = p.sneakAttack ? ' (includes Sneak Attack)' : '';
      const hurt = this.#damage({ kind: 'monster', ref: target }, res.damage.total, { damageType: spec.damageType });
      return { kind: roll.kind, hit: true, text: `${head} ${res.crit ? 'CRITICAL HIT' : 'HIT'}${sneak}. ${hurt}${this.#aftermath()}` };
    }

    if (roll.kind === 'death_save') {
      const res = rollDeathSave(this.dice, character.death, { tone: s.tone });
      character.death = res.death;
      const outcomes = {
        revived: 'a natural 20: back on their feet with 1 Hit Point',
        success: `a success (${res.death.successes} of 3)`,
        failure: `a failure (${res.death.failures} of 3)`,
        stable: 'a third success: stable, but still unconscious',
        knocked_out: 'out cold until the fight is over',
        dead: 'a third failure: dead',
      };
      if (res.outcome === 'revived') character.hp = 1;
      this.emit('roll', {
        actor: character.name, label: roll.label, rolls: [res.natural], natural: res.natural, bonus: 0,
        total: res.natural, target: '10 or higher', outcome: res.outcome, rollId,
      });
      return {
        kind: roll.kind, outcome: res.outcome,
        text: `${character.name}'s death saving throw: rolled ${res.natural}: ${outcomes[res.outcome]}.${this.#aftermath()}`,
      };
    }
    throw new Error(`unknown roll kind: ${roll.kind}`);
  }

  // ───────────────────────────── combat ─────────────────────────────

  currentActor() {
    const c = this.state.combat;
    if (!c) return null;
    const entry = c.order[c.turn];
    return entry.kind === 'pc' ? this.state.characters[entry.id] : this.state.monsters[entry.id];
  }

  /** Put monsters on the table and roll initiative. Also used for reinforcements. */
  startCombat(enemies) {
    const s = this.state;
    if (s.phase !== 'playing') throw new GameError('The game is not in play.');
    if (!Array.isArray(enemies) || enemies.length === 0) throw new GameError('start_combat needs at least one enemy.');
    const living = Object.values(s.monsters).filter((m) => !m.dead).length;
    if (living + enemies.length > MAX_MONSTERS) throw new GameError(`At most ${MAX_MONSTERS} enemies can be in a fight.`);
    for (const e of enemies) {
      if (!findMonster(e.monsterId)) throw new GameError(`Unknown monster id "${e.monsterId}". Use an id from the monster list.`);
    }

    const added = [];
    for (const e of enemies) {
      const stat = findMonster(e.monsterId);
      const id = `m${s.nextId++}`;
      const taken = Object.values(s.monsters).map((m) => m.name);
      let name = clean(e.name, 40) || stat.name;
      if (taken.includes(name)) {
        let n = 2;
        while (taken.includes(`${name} ${n}`)) n++;
        name = `${name} ${n}`;
      }
      const monster = buildMonster(stat, { id, name, zone: clean(e.zone, 40) || s.scene.zones[0] || 'here' });
      s.monsters[id] = monster;
      added.push(monster);
    }

    const rollInit = (creature, kind) => ({ id: creature.id, kind, init: this.dice.d(20) + creature.initiative });
    const reinforcements = Boolean(s.combat);
    if (!s.combat) {
      const order = [
        ...Object.values(s.characters).filter((c) => !c.death.dead).map((c) => rollInit(c, 'pc')),
        ...added.map((m) => rollInit(m, 'monster')),
      ];
      order.sort((a, b) => b.init - a.init || (a.kind === 'pc' ? -1 : 1));
      // Start before the first entry so the usual advance skips anyone who cannot act.
      s.combat = { round: 1, order, turn: -1, acted: false };
    } else {
      const acting = s.combat.order[s.combat.turn].id;
      s.combat.order.push(...added.map((m) => rollInit(m, 'monster')));
      s.combat.order.sort((a, b) => b.init - a.init || (a.kind === 'pc' ? -1 : 1));
      s.combat.turn = s.combat.order.findIndex((e) => e.id === acting);
    }

    this.emit('combat', { started: !reinforcements, enemies: added.map((m) => m.name) });
    const names = s.combat.order.map((e) => `${this.#nameOf(e)} (${e.id}, initiative ${e.init})`).join(', ');
    const enemyText = added.map((m) => `${m.name} (id ${m.id}, AC ${m.ac}, ${m.hp} HP, in "${m.zone}")`).join('; ');
    if (reinforcements) return `Reinforcements join: ${enemyText}. Initiative order is now: ${names}.`;
    return `Combat begins. Enemies: ${enemyText}. Initiative order: ${names}. ${this.endTurn().text}`;
  }

  monsterAttack({ monsterId, targetId, attackName, mode = 'normal' }) {
    const monster = this.#livingMonster(monsterId);
    this.#assertTurn(monster);
    const target = this.#creature(targetId);
    if (target.kind !== 'pc') throw new GameError('Monsters attack player characters; give a character id.');
    if (target.ref.death.dead) throw new GameError(`${target.ref.name} is dead.`);
    const attack = monster.attacks.find((a) => a.name.toLowerCase() === String(attackName).toLowerCase()) ?? monster.attacks[0];
    const res = resolveAttack(this.dice, { toHit: attack.toHit, ac: target.ref.ac, mode: this.#mode(mode), damageDice: attack.dice });
    this.state.combat.acted = true;
    this.emit('roll', {
      actor: monster.name, label: `${attack.name} attack on ${target.ref.name}`, rolls: res.rolls, natural: res.natural,
      bonus: attack.toHit, total: res.total, target: `AC ${target.ref.ac}`,
      outcome: res.crit ? 'crit' : res.hit ? 'hit' : 'miss', auto: true,
    });
    const head = `${monster.name}'s ${attack.name} against ${target.ref.name}: rolled ${res.natural} ${signed(attack.toHit)} = ${res.total} against AC ${target.ref.ac}:`;
    if (!res.hit) return `${head} MISS.`;
    const hurt = this.#damage(target, res.damage.total, { damageType: attack.damageType, crit: res.crit });
    return `${head} ${res.crit ? 'CRITICAL HIT' : 'HIT'}. ${hurt}${this.#aftermath()}`;
  }

  /**
   * Move to the next creature able to act. Returns { text } and, when that
   * creature is a dying character, { deathSaveFor } so the caller can ask the
   * player for the roll.
   */
  endTurn() {
    const c = this.state.combat;
    if (!c) throw new GameError('There is no combat to advance. Just narrate.');
    for (let step = 0; step < c.order.length; step++) {
      c.turn += 1;
      if (c.turn >= c.order.length) {
        c.turn = 0;
        c.round += 1;
      }
      c.acted = false;
      const entry = c.order[c.turn];
      if (entry.kind === 'monster') {
        if (this.state.monsters[entry.id]?.dead !== false) continue;
      } else {
        const pc = this.state.characters[entry.id];
        if (pc.death.dead) continue;
        if (pc.hp <= 0) {
          if (pc.death.stable) continue;
          this.#announceTurn();
          return { text: `${pc.name} is dying and must make a death saving throw.`, deathSaveFor: pc.id };
        }
      }
      this.#announceTurn();
      return { text: this.#turnInstruction() };
    }
    this.#finishCombat();
    return { text: 'Nobody is left who can act. Combat is over.' };
  }

  /** The DM ends the fight early (enemies flee, surrender, or the scene moves on). */
  endCombat() {
    if (!this.state.combat) throw new GameError('There is no combat to end.');
    this.#finishCombat();
    return 'Combat is over. Any remaining enemies have left the fight.';
  }

  // ───────────────────────────── world ─────────────────────────────

  /** Damage or healing from the world: traps, falls, potions, rest. */
  adjustHp({ targetId, kind, dice, damageType = '', reason = '' }) {
    const target = this.#creature(targetId);
    let rolled;
    try {
      rolled = rollDice(this.dice, String(dice));
    } catch {
      throw new GameError(`"${dice}" is not dice. Use a form like 2d6, 1d4+2 or 5.`);
    }
    const why = clean(reason, 120);
    if (kind === 'heal') {
      if (target.kind === 'monster') throw new GameError('Only player characters can be healed.');
      if (target.ref.death.dead) throw new GameError(`${target.ref.name} is dead.`);
      return `${why ? `${why}: ` : ''}${this.#heal(target.ref, rolled.total)}`;
    }
    if (kind !== 'damage') throw new GameError('kind must be damage or heal.');
    if (target.kind === 'monster' && target.ref.dead) throw new GameError(`${target.ref.name} is already dead.`);
    if (target.kind === 'pc' && target.ref.death.dead) throw new GameError(`${target.ref.name} is dead.`);
    return `${why ? `${why}: ` : ''}${this.#damage(target, rolled.total, { damageType: clean(damageType, 20) })}${this.#aftermath()}`;
  }

  move({ creatureId, zone }) {
    const target = this.#creature(creatureId);
    const where = clean(zone, 40);
    if (!where) throw new GameError('zone must be a short place name.');
    target.ref.zone = where;
    if (!this.state.scene.zones.includes(where)) this.state.scene.zones.push(where);
    return `${target.ref.name} is now in "${where}".`;
  }

  updateInventory({ characterId, item, change }) {
    const character = this.#character(characterId);
    const name = clean(item, 60);
    if (!name || !Number.isInteger(change) || change === 0) throw new GameError('Give an item name and a non-zero whole number change.');
    const entry = character.inventory.find((i) => i.name.toLowerCase() === name.toLowerCase());
    if (change < 0) {
      if (!entry || entry.qty < -change) throw new GameError(`${character.name} does not have ${-change} × ${name}.`);
      entry.qty += change;
      if (entry.qty === 0) character.inventory.splice(character.inventory.indexOf(entry), 1);
      this.emit('note', { text: `${character.name} uses ${name}${change < -1 ? ` × ${-change}` : ''}.` });
    } else {
      if (entry) entry.qty += change;
      else character.inventory.push({ name, qty: change });
      this.emit('note', { text: `${character.name} gains ${name}${change > 1 ? ` × ${change}` : ''}.` });
    }
    return `${character.name} now has: ${character.inventory.map((i) => `${i.name} × ${i.qty}`).join(', ') || 'nothing'}.`;
  }

  setScene({ index, title, zones }) {
    const s = this.state;
    const list = (Array.isArray(zones) ? zones : []).map((z) => clean(z, 40)).filter(Boolean).slice(0, 8);
    s.scene = { index: Number.isInteger(index) ? index : s.scene.index + 1, title: clean(title, 80), zones: list };
    if (list.length > 0) {
      for (const c of Object.values(s.characters)) c.zone = list[0];
    }
    this.emit('scene', { title: s.scene.title });
    return `Scene set: "${s.scene.title}". Zones: ${list.join(', ') || 'none'}. The party starts in "${list[0] ?? 'here'}".`;
  }

  endAdventure({ outcome, epilogue }) {
    const s = this.state;
    if (s.phase !== 'playing') throw new GameError('The game is not in play.');
    if (!['victory', 'defeat', 'bittersweet'].includes(outcome)) throw new GameError('outcome must be victory, defeat or bittersweet.');
    if (s.combat) this.#finishCombat();
    s.pendingRolls = [];
    s.phase = 'ended';
    s.outcome = outcome;
    s.epilogue = clean(epilogue, 1200);
    this.emit('ended', { outcome, epilogue: s.epilogue });
    return 'The adventure is over. Do not call any more tools.';
  }

  /**
   * The host moves a stuck fight along. Returns a note for the DM, who ends
   * the turn through the usual end_turn tool so death saves still happen.
   */
  skipTurn(playerId) {
    const s = this.state;
    if (playerId !== s.hostId) throw new GameError('Only the host can skip a turn.');
    if (!s.combat) throw new GameError('There is no turn to skip.');
    if (s.pendingRolls.length > 0) throw new GameError('Waiting on a dice roll first.');
    const skipped = this.currentActor().name;
    this.emit('note', { text: `The host skipped ${skipped}'s turn.` });
    return `[table] The host has skipped ${skipped}'s turn because the player is away. Call end_turn now and carry on.`;
  }

  // ───────────────────────────── summaries ─────────────────────────────

  /**
   * If the game cannot move until the DM acts (it is an enemy's turn, or the
   * turn of a character who cannot act), the reminder to send it. Otherwise null.
   */
  turnOwedByDm() {
    const s = this.state;
    if (s.phase !== 'playing' || !s.combat || s.pendingRolls.length > 0) return null;
    const entry = s.combat.order[s.combat.turn];
    if (entry.kind === 'monster') {
      const m = s.monsters[entry.id];
      if (!m || m.dead) return '[table] The acting enemy is gone. Call end_turn now.';
      return `[table] It is still ${m.name}'s turn (enemy, id ${m.id}) and the players cannot act until it ends. ${s.combat.acted ? 'Call end_turn now.' : 'Take its turn now: one monster_attack, then end_turn.'}`;
    }
    const pc = s.characters[entry.id];
    if (pc.hp <= 0) return `[table] ${pc.name} cannot act. Call end_turn now.`;
    return null;
  }

  /** One line of current facts, appended to each player message for the DM. */
  stateLine() {
    const s = this.state;
    const party = Object.values(s.characters).map((c) => {
      const status = c.death.dead ? 'DEAD' : c.hp <= 0 ? 'unconscious' : `${c.hp}/${c.maxHp} HP`;
      const slots = c.slots.max ? `, spell slots ${c.slots.max - c.slots.used}/${c.slots.max}` : '';
      const uses = Object.entries(c.uses).map(([k, u]) => `, ${k} ${u.max - u.used}/${u.max}`).join('');
      return `${c.name} (${c.id}) ${status}${slots}${uses}, in "${c.zone ?? 'unset'}"`;
    });
    const parts = [`Scene ${s.scene.index}: "${s.scene.title ?? 'not set'}".`, `Party: ${party.join('; ')}.`];
    if (s.combat) {
      const enemies = Object.values(s.monsters).filter((m) => !m.dead)
        .map((m) => `${m.name} (${m.id}) ${m.hp}/${m.maxHp} HP, AC ${m.ac}, in "${m.zone}"`);
      parts.push(`Combat round ${s.combat.round}; acting now: ${this.currentActor().name}. Enemies: ${enemies.join('; ')}.`);
    } else {
      parts.push('Not in combat.');
    }
    return `[table state] ${parts.join(' ')}`;
  }

  // ───────────────────────────── internals ─────────────────────────────

  #characterOf(playerId) {
    const player = this.state.players[playerId];
    if (!player) throw new GameError('You are not seated at this table.');
    return this.state.characters[player.characterId];
  }

  #character(id) {
    const c = this.state.characters[id];
    if (!c) {
      const options = Object.values(this.state.characters).map((x) => `${x.id} (${x.name})`).join(', ');
      throw new GameError(`No character with id "${id}". Characters: ${options}.`);
    }
    return c;
  }

  #creature(id) {
    if (this.state.characters[id]) return { kind: 'pc', ref: this.state.characters[id] };
    if (this.state.monsters[id]) return { kind: 'monster', ref: this.state.monsters[id] };
    const ids = [...Object.keys(this.state.characters), ...Object.values(this.state.monsters).filter((m) => !m.dead).map((m) => m.id)];
    throw new GameError(`No creature with id "${id}". Valid ids: ${ids.join(', ') || 'none'}.`);
  }

  #livingMonster(id) {
    const m = this.state.monsters[id];
    if (!m) {
      if (!this.state.combat) throw new GameError('There are no enemies on the table. Call start_combat first.');
      const ids = Object.values(this.state.monsters).filter((x) => !x.dead).map((x) => `${x.id} (${x.name})`);
      throw new GameError(`No enemy with id "${id}". Enemies: ${ids.join(', ')}.`);
    }
    if (m.dead) throw new GameError(`${m.name} is already dead.`);
    return m;
  }

  #assertTurn(creature) {
    const c = this.state.combat;
    if (!c) throw new GameError('Attacks happen in combat. Call start_combat first.');
    const actor = this.currentActor();
    if (actor.id !== creature.id) throw new GameError(`It is ${actor.name}'s turn (${actor.id}), not ${creature.name}'s.`);
    if (c.acted) throw new GameError(`${creature.name} has already acted this turn. Call end_turn.`);
  }

  #mode(mode) {
    return MODES.includes(mode) ? mode : 'normal';
  }

  #nameOf(entry) {
    return (entry.kind === 'pc' ? this.state.characters[entry.id] : this.state.monsters[entry.id]).name;
  }

  #addRoll(character, { kind, label, reason, params }) {
    const roll = { id: `r${this.state.nextId++}`, playerId: character.playerId, characterId: character.id, kind, label, reason, params };
    this.state.pendingRolls.push(roll);
    this.emit('roll_requested', { rollId: roll.id, characterId: character.id, name: character.name, label, reason });
    return roll;
  }

  #spend(character, power) {
    if (power.cost === 'cantrip') return '';
    if (power.cost === 'slot') {
      if (character.slots.used >= character.slots.max) throw new GameError(`${character.name} has no spell slots left.`);
      character.slots.used += 1;
      return ` (spell slots left: ${character.slots.max - character.slots.used})`;
    }
    const pool = character.uses[power.cost.uses];
    if (!pool || pool.used >= pool.max) throw new GameError(`${character.name} has no uses of ${power.name} left.`);
    pool.used += 1;
    return ` (uses left: ${pool.max - pool.used})`;
  }

  #heal(character, amount) {
    const before = character.hp;
    character.hp = Math.min(character.maxHp, character.hp + amount);
    if (before <= 0 && character.hp > 0) character.death = freshDeathState();
    this.state.partyDown = false;
    this.emit('heal', { targetId: character.id, name: character.name, amount: character.hp - before, hp: character.hp, maxHp: character.maxHp });
    return `${character.name} regains ${character.hp - before} Hit Points (${character.hp}/${character.maxHp}).${before <= 0 ? ` ${character.name} is conscious again.` : ''}`;
  }

  /** Apply damage to a creature and describe what it did. */
  #damage(target, amount, { damageType = '', crit = false } = {}) {
    const type = damageType ? ` ${damageType}` : '';
    if (target.kind === 'monster') {
      const m = target.ref;
      m.hp = Math.max(0, m.hp - amount);
      if (m.hp === 0) m.dead = true;
      this.emit('damage', { targetId: m.id, name: m.name, amount, damageType, status: m.dead ? 'dead' : healthWord(m) });
      return m.dead
        ? `${m.name} takes ${amount}${type} damage and is DEAD.`
        : `${m.name} takes ${amount}${type} damage (${m.hp}/${m.maxHp} HP left).`;
    }
    const c = target.ref;
    if (c.hp > 0) {
      c.hp = Math.max(0, c.hp - amount);
      if (c.hp > 0) {
        this.emit('damage', { targetId: c.id, name: c.name, amount, damageType, status: 'up', hp: c.hp, maxHp: c.maxHp });
        return `${c.name} takes ${amount}${type} damage (${c.hp}/${c.maxHp} HP left).`;
      }
      // Outside a fight there are no turns for death saves, so the character is simply out.
      c.death = { ...freshDeathState(), stable: !this.state.combat };
      this.emit('damage', { targetId: c.id, name: c.name, amount, damageType, status: 'down', hp: 0, maxHp: c.maxHp });
      return `${c.name} takes ${amount}${type} damage, drops to 0 Hit Points and falls UNCONSCIOUS.`;
    }
    const res = failFromDamage(c.death, { crit, tone: this.state.tone });
    c.death = res.death;
    this.emit('damage', { targetId: c.id, name: c.name, amount, damageType, status: res.outcome === 'dead' ? 'dead' : 'down', hp: 0, maxHp: c.maxHp });
    if (res.outcome === 'dead') return `${c.name} is struck while down and DIES.`;
    if (res.outcome === 'knocked_out') return `${c.name} is struck while down and is out cold until the fight ends.`;
    return `${c.name} is struck while down: a failed death save (${c.death.failures} of 3).`;
  }

  /** After damage: has the fight been won, or the party lost? Returns text for the DM. */
  #aftermath() {
    const s = this.state;
    const characters = Object.values(s.characters);
    if (characters.length > 0 && characters.every((c) => c.hp <= 0)) {
      if (!s.partyDown) {
        s.partyDown = true;
        s.pendingRolls = [];
        if (s.combat) this.#finishCombat({ revive: false });
        this.emit('note', { text: 'The whole party is down.' });
      }
      return ' EVERY PLAYER CHARACTER IS DOWN. The adventure ends in defeat: narrate a short ending and call end_adventure with outcome "defeat".';
    }
    if (s.combat && Object.values(s.monsters).every((m) => m.dead)) {
      this.#finishCombat();
      return ' All enemies are defeated. Combat is over: do not call end_turn.';
    }
    return '';
  }

  #finishCombat({ revive = true } = {}) {
    const s = this.state;
    s.combat = null;
    s.monsters = {};
    s.pendingRolls = s.pendingRolls.filter((r) => r.kind === 'check');
    if (revive) {
      for (const c of Object.values(s.characters)) {
        if (c.hp <= 0 && !c.death.dead) {
          c.hp = 1;
          c.death = freshDeathState();
          this.emit('note', { text: `${c.name} comes round with 1 Hit Point.` });
        }
      }
    }
    this.emit('combat', { ended: true });
  }

  #announceTurn() {
    const c = this.state.combat;
    const entry = c.order[c.turn];
    this.emit('turn', { round: c.round, id: entry.id, name: this.#nameOf(entry), kind: entry.kind });
  }

  #turnInstruction() {
    const c = this.state.combat;
    const entry = c.order[c.turn];
    const name = this.#nameOf(entry);
    if (entry.kind === 'monster') {
      return `Round ${c.round}. Acting now: ${name} (enemy, id ${entry.id}). Take its turn now: one monster_attack, then end_turn.`;
    }
    return `Round ${c.round}. Acting now: ${name} (player character, id ${entry.id}). Describe the moment in a sentence or two, then stop and wait for the player.`;
  }
}

function healthWord(monster) {
  const ratio = monster.hp / monster.maxHp;
  if (ratio > 0.5) return 'hurt';
  return 'bloodied';
}

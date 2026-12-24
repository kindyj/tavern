// The side panel: the party's sheets, the initiative order and, for the host,
// what the session has cost. Rebuilt from the latest view each time.

import { el } from './api.js';

const ABILITIES = [['str', 'STR'], ['dex', 'DEX'], ['con', 'CON'], ['int', 'INT'], ['wis', 'WIS'], ['cha', 'CHA']];
const mod = (score) => {
  const m = Math.floor((score - 10) / 2);
  return m >= 0 ? `+${m}` : `${m}`;
};
const pips = (left, max) => '●'.repeat(left) + '○'.repeat(max - left);
const title = (key) => key.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

function sheet(c, view, openIds) {
  const player = view.players.find((p) => p.id === c.playerId);
  const status = c.death.dead ? 'Dead' : c.hp <= 0 ? (c.death.stable ? 'Out cold' : 'Dying') : `${c.hp} / ${c.maxHp} HP`;
  const lines = [el('div', { class: 'line' }, el('span', {}, status), el('span', {}, `AC ${c.ac}`))];
  if (c.hp <= 0 && !c.death.dead && !c.death.stable) {
    lines.push(el('div', { class: 'line' }, el('span', {}, `Saves ✓ ${c.death.successes}/3`), el('span', {}, `✗ ${c.death.failures}/3`)));
  }
  if (c.slots.max > 0) {
    lines.push(el('div', { class: 'line' }, el('span', {}, 'Spell slots'), el('span', { class: 'pips' }, pips(c.slots.max - c.slots.used, c.slots.max))));
  }
  for (const [key, use] of Object.entries(c.uses)) {
    lines.push(el('div', { class: 'line' }, el('span', {}, title(key)), el('span', { class: 'pips' }, pips(use.max - use.used, use.max))));
  }
  const attackLine = (a) => `${a.name}: +${a.toHit} to hit, ${a.dice}${a.damageBonus ? `+${a.damageBonus}` : ''} ${a.damageType}`;
  const powerItem = (p) => el('li', {}, el('strong', {}, p.name), ` (${p.cost}) `, p.text);
  // Your own card shows what you can do without opening anything.
  const mine = c.playerId === view.you;
  const actions = mine
    ? el('div', { class: 'abilities' },
        el('h3', {}, 'Attacks'),
        el('ul', {}, c.attacks.map((a) => el('li', {}, attackLine(a)))),
        c.powers.length > 0 ? [el('h3', {}, 'Spells and abilities'), el('ul', {}, c.powers.map(powerItem))] : null)
    : null;
  const details = el('details', { 'data-id': c.id, open: openIds.has(c.id) },
    el('summary', {}, 'Sheet'),
    el('div', { class: 'line' }, ...ABILITIES.map(([k, label]) => el('span', {}, `${label} ${mod(c.abilities[k])}`))),
    el('ul', {},
      mine ? null : [...c.attacks.map((a) => el('li', {}, attackLine(a))), ...c.powers.map(powerItem)],
      c.features.map((f) => el('li', {}, f)),
      el('li', {}, `Skills: ${c.skills.map(title).join(', ')}`),
      el('li', {}, `Carrying: ${c.inventory.map((i) => (i.qty > 1 ? `${i.name} × ${i.qty}` : i.name)).join(', ') || 'nothing'}`),
    ));
  return el('div', { class: `sheet${c.playerId === view.you ? ' me' : ''}${c.hp <= 0 ? ' out' : ''}` },
    el('div', { class: 'name' },
      el('span', {}, el('span', { class: `dot${player?.connected ? ' on' : ''}`, title: player?.connected ? 'online' : 'away' }), c.name),
      el('small', {}, c.className)),
    el('div', { class: `bar${c.hp / c.maxHp <= 0.34 ? ' low' : ''}` }, el('i', { style: `width:${Math.max(0, (c.hp / c.maxHp) * 100)}%` })),
    lines,
    actions,
    details);
}

export function renderPanel(container, view) {
  // Keep sheets the player opened open across re-renders.
  const openIds = new Set([...container.querySelectorAll('details[open]')].map((d) => d.dataset.id));
  const parts = [el('h2', {}, 'Party'), view.characters.map((c) => sheet(c, view, openIds))];

  if (view.combat) {
    parts.push(el('h2', {}, `Initiative · round ${view.combat.round}`));
    parts.push(el('ol', { class: 'order' }, view.combat.order.map((entry) => {
      const enemy = view.enemies.find((e) => e.id === entry.id);
      return el('li', { class: `${entry.current ? 'now' : ''}${entry.kind === 'monster' ? ' foe' : ''}` },
        el('span', {}, entry.name), enemy ? el('small', {}, enemy.status) : null);
    })));
  }
  if (view.scene.zones.length > 0) {
    parts.push(el('h2', {}, 'Places'));
    parts.push(el('ul', { class: 'order' }, view.scene.zones.map((zone) => {
      const here = [
        ...view.characters.filter((c) => c.zone === zone).map((c) => c.name),
        ...view.enemies.filter((e) => e.zone === zone).map((e) => e.name),
      ];
      return el('li', {}, el('span', {}, zone), el('small', {}, here.join(', ')));
    })));
  }
  if (view.usage && view.usage.calls > 0) {
    parts.push(el('h2', {}, 'Session cost (host only)'));
    parts.push(el('p', { class: 'muted', style: 'font-size:0.8rem;margin:0' },
      `About $${view.usage.cost.toFixed(2)} over ${view.usage.calls} DM calls.`));
  }
  container.replaceChildren(...parts.flat());
}

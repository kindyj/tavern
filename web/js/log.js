// Turns game events into the story log. One function per event type; an event
// type without a renderer is simply not shown.

import { el } from './api.js';

const GOOD = new Set(['success', 'hit', 'crit', 'revived', 'stable']);
const OUTCOME_WORDS = {
  success: 'success', failure: 'failure', hit: 'hit', miss: 'miss', crit: 'critical hit',
  revived: 'back up!', stable: 'stable', knocked_out: 'out cold', dead: 'dead',
};
const signed = (n) => (n >= 0 ? `+ ${n}` : `− ${-n}`);

const RENDERERS = {
  narration: (d) => el('div', { class: 'narration' }, d.text),
  said: (d, ctx) => el('div', { class: 'said' }, d.playerId === ctx.you ? null : el('span', { class: 'who' }, d.name), d.text),
  joined: (d) => note(`${d.name} the ${d.className} sits down at the table.`),
  phase: (d) => (d.phase === 'playing' ? el('div', { class: 'divider' }, d.title) : null),
  scene: (d) => (d.title ? note(d.title, 'turn') : null),
  note: (d) => note(d.text),
  error: (d) => note(d.text, 'err'),
  combat: (d) => (d.started ? el('div', { class: 'divider' }, 'Roll for initiative') : d.ended ? note('The fight is over.', 'turn') : note(`${d.enemies.join(', ')} join the fight.`)),
  turn: (d) => note(`Round ${d.round} · ${d.name}'s turn`, 'turn'),
  damage: (d) => note(`${d.name} takes ${d.amount}${d.damageType ? ` ${d.damageType}` : ''} damage${{ dead: ' and falls.', down: ' and goes down!' }[d.status] ?? '.'}`),
  heal: (d) => note(`${d.name} regains ${d.amount} Hit Points.`),
  roll(d) {
    const tone = GOOD.has(d.outcome) ? 'good' : 'bad';
    const sum = d.bonus ? `${d.natural} ${signed(d.bonus)} = ${d.total}` : `${d.total}`;
    return el('div', { class: `dice ${tone}${d.auto ? ' foe' : ''}` },
      el('div', { class: 'face', title: d.rolls.length > 1 ? `rolled ${d.rolls.join(' and ')}` : 'd20' }, d.natural),
      el('div', { class: 'label' }, `${d.actor} · ${d.label}`),
      el('div', { class: 'sum' }, `${sum} vs ${d.target} · `, el('b', {}, OUTCOME_WORDS[d.outcome] ?? d.outcome)));
  },
  ended: (d) => el('div', { class: 'ending' },
    el('h2', {}, { victory: 'Victory', defeat: 'Defeat', bittersweet: 'The End' }[d.outcome] ?? 'The End'),
    el('p', {}, d.epilogue),
    el('a', { href: '/' }, 'Open a new table')),
};

function note(text, extra = '') {
  return el('div', { class: `note ${extra}` }, text);
}

export function createLog(container, scroller) {
  let streaming = null;
  let streamed = ''; // everything received so far for the reply being written
  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
  const stick = (wasNear) => { if (wasNear) scroller.scrollTop = scroller.scrollHeight; };

  return {
    reset() {
      container.replaceChildren();
      streaming = null;
    },
    /** Append finished events. */
    add(events, ctx) {
      const wasNear = nearBottom();
      for (const event of events) {
        // The finished narration replaces the text that was streaming in.
        if (event.type === 'narration' || event.type === 'error') this.clearStream();
        const node = RENDERERS[event.type]?.(event.data, ctx);
        if (node) container.append(node);
      }
      stick(wasNear || events.some((e) => e.type === 'said' && e.data.playerId === ctx.you));
    },
    /** Show narration while the DM is still writing it. */
    stream(text) {
      const wasNear = nearBottom();
      streamed += text;
      // The suggested actions at the end of a reply become buttons, not prose:
      // hide the block, and a last line that may be its marker arriving.
      let visible = streamed;
      const marker = visible.search(/^[ \t]*\[choices\]/im);
      if (marker !== -1) visible = visible.slice(0, marker);
      else if ('[choices]'.startsWith(visible.slice(visible.lastIndexOf('\n') + 1).trim().toLowerCase())) visible = visible.slice(0, visible.lastIndexOf('\n') + 1);
      if (!visible.trim()) return;
      if (!streaming) {
        streaming = el('div', { class: 'narration streaming' });
        container.append(streaming);
      }
      streaming.textContent = visible.trimEnd();
      stick(wasNear);
    },
    clearStream() {
      streaming?.remove();
      streaming = null;
      streamed = '';
    },
    scrollToEnd() {
      scroller.scrollTop = scroller.scrollHeight;
    },
  };
}

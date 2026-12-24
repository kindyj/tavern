// The table page: seats the player if needed, then keeps the page in step with
// the server. All game logic lives on the server; this file only shows the
// latest view and sends the player's intents.

import { api, seats, el } from './api.js';
import { connect } from './socket.js';
import { createLog } from './log.js';
import { renderPanel } from './panel.js';
import { mountCharacterForm } from './characterForm.js';

const roomId = location.pathname.split('/').filter(Boolean).pop();
const $ = (id) => document.getElementById(id);

const ui = {
  join: $('join'), joinForm: $('join-form'), joinInfo: $('join-info'), joinError: $('join-error'),
  table: $('table'), title: $('title'), scene: $('scene'),
  lobby: $('lobby'), seats: $('seats'), share: $('share-link'), copy: $('copy-link'),
  lobbyTheme: $('lobby-theme'), start: $('start'), lobbyWait: $('lobby-wait'),
  panel: $('panel'), notes: $('notes'), notesStatus: $('notes-status'), side: $('side'), sideToggle: $('side-toggle'),
  status: $('status'), actions: $('actions'), say: $('say'), text: $('say-text'), send: $('say-send'),
};
const log = createLog($('log-inner'), $('log'));

let view = null;
let socket = null;
let online = false;
let notice = ''; // a refusal from the server, shown until the next update

// ───────────────────────── seating ─────────────────────────

async function showJoin() {
  ui.join.hidden = false;
  let info;
  try {
    info = await api.roomInfo(roomId);
  } catch (err) {
    ui.joinInfo.textContent = err.message;
    return;
  }
  const who = info.players.map((p) => `${p.name} the ${p.className}`).join(', ');
  if (info.phase !== 'lobby') {
    ui.joinInfo.textContent = 'This game has already started. To get back to your character, open the link in the browser you joined with.';
    return;
  }
  if (info.full) {
    ui.joinInfo.textContent = `This table is full (${who}).`;
    return;
  }
  ui.joinInfo.textContent = `${info.theme ? `Adventure: ${info.theme}. ` : ''}Already here: ${who}.`;
  const readCharacter = await mountCharacterForm($('character'));
  ui.joinForm.hidden = false;
  ui.joinForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    ui.joinError.textContent = '';
    try {
      const seat = await api.join(roomId, readCharacter());
      seats.set(roomId, seat.token);
      ui.join.hidden = true;
      sit(seat.token);
    } catch (err) {
      ui.joinError.textContent = err.message;
    }
  });
}

function sit(token) {
  ui.table.hidden = false;
  socket = connect({
    roomId,
    token,
    onStatus(status) {
      online = status === 'open';
      if (status === 'refused') {
        ui.table.hidden = true;
        showJoin();
        return;
      }
      render();
    },
    onMessage(message) {
      if (message.type === 'snapshot') {
        log.reset();
        apply(message);
        log.scrollToEnd();
      } else if (message.type === 'update') {
        apply(message);
        if (!view.busy) log.clearStream(); // a reply with no narration leaves nothing to replace it
      } else if (message.type === 'dm_delta') {
        log.stream(message.text);
      } else if (message.type === 'error') {
        notice = message.message;
        render();
      }
    },
  });
}

function apply({ events, view: next }) {
  view = next;
  if (events.length > 0) {
    notice = '';
    log.add(events, { you: view.you });
  }
  if (!view.busy) log.clearStream();
  render();
}

// ───────────────────────── rendering ─────────────────────────

function me() {
  return view.characters.find((c) => c.playerId === view.you);
}

function currentActor() {
  return view.combat?.order.find((entry) => entry.current) ?? null;
}

/** What the composer should show: a status line, whether typing is allowed, and any buttons. */
function composerState() {
  if (!online) return { status: 'Reconnecting…', canSay: false };
  if (view.phase === 'lobby') return { status: '', canSay: false, hide: true };
  if (view.phase === 'generating') return { status: 'The DM is preparing your adventure. This takes up to a minute…', canSay: false };
  if (view.phase === 'ended') return { status: 'The adventure is over.', canSay: false, hide: true };

  const host = view.you === view.hostId;
  const nameOf = (characterId) => view.characters.find((c) => c.id === characterId)?.name ?? 'someone';

  const mine = view.pendingRolls.find((r) => r.playerId === view.you);
  if (mine) return { status: '', canSay: false, roll: mine };
  const theirs = view.pendingRolls[0];
  if (theirs) {
    // The host can roll for a player who is away, so one absence cannot stall the table.
    return { status: `Waiting for ${nameOf(theirs.characterId)} to roll.`, canSay: false, rollFor: host ? theirs : null };
  }

  const character = me();
  const actor = currentActor();
  const retry = view.canRetry;
  // Offered to the host whenever someone else's character holds the turn.
  const skip = host && !view.busy && actor?.kind === 'pc' && actor.id !== character.id;
  if (character.death.dead) return { status: 'Your character has died. You can watch the rest.', canSay: false, retry, skip };
  if (actor && actor.id !== character.id) {
    return { status: view.busy ? 'The DM is writing…' : `It is ${actor.name}'s turn.`, canSay: false, retry, skip };
  }
  if (view.busy) return { status: 'The DM is writing…', canSay: false };
  if (retry) return { status: 'The DM has not answered yet.', canSay: !view.combat, retry };
  return { status: actor ? 'Your turn. What do you do?' : '', canSay: true };
}

// Private notes. The text box is the source while you type; the server's copy
// replaces it only when you have nothing unsaved (first load, another device).
let notesDirty = false;
let notesTimer = null;

function saveNotes() {
  clearTimeout(notesTimer);
  notesTimer = null;
  if (notesDirty && online) socket.send({ type: 'notes', text: ui.notes.value });
}

function renderNotes() {
  if (view.notes === ui.notes.value) notesDirty = false;
  else if (!notesDirty) ui.notes.value = view.notes;
  else if (online && !notesTimer) notesTimer = setTimeout(saveNotes, 800); // e.g. typed while offline
  ui.notesStatus.textContent = notesDirty ? (online ? 'Saving…' : 'Will save when reconnected.') : (ui.notes.value ? 'Saved. Only you can see these.' : '');
}

ui.notes.addEventListener('input', () => {
  notesDirty = true;
  clearTimeout(notesTimer);
  notesTimer = setTimeout(saveNotes, 800);
  ui.notesStatus.textContent = online ? 'Saving…' : 'Will save when reconnected.';
});
ui.notes.addEventListener('blur', saveNotes);
addEventListener('pagehide', saveNotes);

function render() {
  if (!view) return;
  document.title = `${view.title ?? 'Tavern'} · Tavern`;
  ui.title.textContent = view.title ?? 'Tavern';
  ui.scene.textContent = view.scene.title ?? '';

  const inLobby = view.phase === 'lobby';
  ui.lobby.hidden = !inLobby;
  if (inLobby) {
    ui.seats.replaceChildren(...view.characters.map((c) => el('li', {},
      `${c.name} the ${c.className}`, c.playerId === view.hostId ? ' (host)' : '', c.playerId === view.you ? ' — you' : '')));
    ui.share.value = location.href;
    ui.lobbyTheme.textContent = `${view.theme ? `Adventure: ${view.theme}. ` : 'A surprise adventure. '}Tone: ${view.tone}.`;
    ui.start.hidden = view.you !== view.hostId;
    ui.start.disabled = !online;
    ui.lobbyWait.hidden = view.you === view.hostId;
  }
  renderPanel(ui.panel, view);
  renderNotes();

  const state = composerState();
  ui.status.textContent = notice || state.status;
  ui.status.classList.toggle('err', Boolean(notice));
  ui.say.hidden = Boolean(state.hide) || Boolean(state.roll);
  ui.text.disabled = !state.canSay;
  ui.send.disabled = !state.canSay;
  ui.text.placeholder = state.canSay ? `What does ${me()?.name ?? 'your character'} do?` : '';

  const buttons = [];
  if (state.roll) {
    buttons.push(el('button', { type: 'button', class: 'primary rollbtn', onclick: () => socket.send({ type: 'roll', rollId: state.roll.id }) },
      `🎲 Roll: ${state.roll.label}`, state.roll.reason ? el('small', {}, state.roll.reason) : null));
  }
  if (state.rollFor) {
    buttons.push(el('button', { type: 'button', onclick: () => socket.send({ type: 'roll', rollId: state.rollFor.id }) },
      `Roll for them: ${state.rollFor.label}`));
  }
  if (state.retry) buttons.push(el('button', { type: 'button', onclick: () => socket.send({ type: 'retry' }) }, 'Retry'));
  if (state.skip) buttons.push(el('button', { type: 'button', onclick: () => socket.send({ type: 'skip_turn' }) }, 'Skip their turn'));
  // The DM's suggested actions, when it is yours to act. Picking one says it;
  // the last button is the open option.
  const choices = state.canSay && buttons.length === 0 ? view.suggestions : [];
  for (const choice of choices) {
    buttons.push(el('button', { type: 'button', onclick: () => socket.send({ type: 'say', text: choice }) }, choice));
  }
  if (choices.length > 0) {
    buttons.push(el('button', { type: 'button', class: 'other', onclick: () => ui.text.focus() }, 'Something else… (type anything below)'));
  }
  ui.actions.classList.toggle('choices', choices.length > 0);
  ui.actions.replaceChildren(...buttons);
}

// ───────────────────────── input ─────────────────────────

function sendSay() {
  const text = ui.text.value.trim();
  if (!text || ui.text.disabled) return;
  socket.send({ type: 'say', text });
  ui.text.value = '';
  ui.text.style.height = '';
}

ui.say.addEventListener('submit', (event) => {
  event.preventDefault();
  sendSay();
});
ui.text.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendSay();
  }
});
ui.text.addEventListener('input', () => {
  ui.text.style.height = 'auto';
  ui.text.style.height = `${Math.min(ui.text.scrollHeight + 2, 128)}px`;
});
ui.start.addEventListener('click', () => socket.send({ type: 'start' }));
ui.copy.addEventListener('click', async () => {
  ui.share.select();
  try {
    await navigator.clipboard.writeText(ui.share.value);
    ui.copy.textContent = 'Copied';
  } catch {
    ui.copy.textContent = 'Press Ctrl+C';
  }
});
ui.sideToggle.addEventListener('click', () => {
  const collapsed = ui.side.classList.toggle('collapsed');
  ui.sideToggle.textContent = collapsed ? 'Party ▾' : 'Party ▴';
});

// ───────────────────────── start ─────────────────────────

const token = seats.get(roomId);
if (token) sit(token);
else showJoin();

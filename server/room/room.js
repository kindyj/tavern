// One live table. It owns the game state and the DM session, runs the DM one
// step at a time, saves after every change and tells connected clients.
//
// Nothing here assumes players are online. An action is validated, applied,
// placed in the DM's conversation and saved in one synchronous step, so the
// game state and the conversation can never disagree on disk; the model call
// that answers it is queued behind any call already running.

import { Game, GameError } from '../game/engine.js';
import { publicView } from '../game/view.js';
import { DmSession } from '../dm/session.js';
import { DmError } from '../dm/llm.js';
import { openingMessage } from '../dm/prompt.js';
import { estimateCost } from '../config.js';
import { SERVER, CLIENT } from '../net/protocol.js';

export class Room {
  constructor({ id, state, dmData, events, store, llm, dice, prices, maxCallsPerRoom }) {
    this.id = id;
    this.state = state;
    this.store = store;
    this.prices = prices;
    this.events = events; // the whole log, oldest first
    this.unsaved = [];
    this.clients = new Set(); // { playerId, send(message) }
    this.jobs = 0; // DM work queued or running
    this.queue = Promise.resolve();
    this.unanswered = new Set(); // players with a message the DM has not reached yet
    this.lastActive = Date.now();
    this.game = new Game(state, { dice, emit: (type, data) => this.#emit(type, data) });
    this.dm = new DmSession({ llm, data: dmData, maxCalls: maxCallsPerRoom });
    this.hooks = {
      game: this.game,
      onText: (text) => this.#broadcast(() => ({ type: SERVER.DM_DELTA, text })),
      checkpoint: () => this.commit(),
    };
  }

  /** True while the DM is working or has work queued. */
  get busy() {
    return this.jobs > 0;
  }

  /** Seat a new player. Returns their id and the token that proves the seat. */
  join(input) {
    const player = this.game.addPlayer(input);
    const token = this.store.createSeat(this.id, player.id);
    this.commit();
    return { playerId: player.id, token };
  }

  /** Connect a client. Returns the function that disconnects it. */
  attach(client) {
    this.clients.add(client);
    this.lastActive = Date.now();
    client.send({ type: SERVER.SNAPSHOT, events: this.events, view: this.view(client.playerId) });
    this.#broadcastView();
    return () => {
      this.clients.delete(client);
      this.#broadcastView();
    };
  }

  /**
   * A player asked to do something. Throws GameError when it is not allowed;
   * otherwise the action is saved now and the DM's answer follows.
   */
  intent(playerId, message) {
    switch (message.type) {
      case CLIENT.START:
        this.game.start(playerId);
        this.commit();
        return this.#enqueue(() => this.#startAdventure());
      case CLIENT.SAY: {
        // One message at a time per player keeps a flood from queueing model calls.
        if (this.unanswered.has(playerId)) throw new GameError('Wait for the DM to answer your last message.');
        const line = this.game.say(playerId, message.text);
        this.dm.post(`${line}\n${this.game.stateLine()}`);
        this.unanswered.add(playerId);
        this.commit();
        return this.#enqueue(() => this.dm.run(this.hooks), () => this.unanswered.delete(playerId));
      }
      case CLIENT.ROLL: {
        const result = this.game.resolveRoll(message.rollId, playerId);
        this.dm.acceptRoll(message.rollId, result, this.game);
        this.commit();
        return this.#enqueue(() => this.dm.run(this.hooks));
      }
      case CLIENT.SKIP_TURN: {
        if (this.busy) throw new GameError('The DM is in the middle of something.');
        const note = this.game.skipTurn(playerId);
        this.dm.post(`${note}\n${this.game.stateLine()}`);
        this.commit();
        return this.#enqueue(() => this.dm.run(this.hooks));
      }
      case CLIENT.NOTES:
        this.game.setNotes(playerId, message.text);
        this.lastActive = Date.now();
        this.store.save(this.id, this.state, this.dm.data, []);
        // Only this player's own devices need to hear about it.
        for (const client of this.clients) {
          if (client.playerId === playerId) client.send({ type: SERVER.UPDATE, events: [], view: this.view(playerId) });
        }
        return Promise.resolve();
      case CLIENT.RETRY:
        if (!this.#canRetry()) throw new GameError('There is nothing to retry.');
        return this.#enqueue(() => this.dm.run(this.hooks));
      default:
        throw new GameError('Unknown action.');
    }
  }

  view(playerId) {
    const usage = { ...this.dm.data.usage, cost: estimateCost(this.dm.data.usage, this.prices) };
    const connected = new Set([...this.clients].map((c) => c.playerId));
    return publicView(this.state, { playerId, busy: this.busy, canRetry: this.#canRetry(), connected, usage });
  }

  /** Save the state and new events, then send them to every client. */
  commit() {
    const events = this.unsaved;
    this.unsaved = [];
    this.lastActive = Date.now();
    this.store.save(this.id, this.state, this.dm.data, events);
    this.#broadcast((client) => ({ type: SERVER.UPDATE, events, view: this.view(client.playerId) }));
  }

  /** Resolves when every queued action has been handled. For tests. */
  idle() {
    return this.queue;
  }

  // The DM owes the table something and is not working on it: after an error,
  // after a restart mid-reply, or when it stopped on an enemy's turn.
  #canRetry() {
    return this.state.phase === 'playing' && !this.busy && this.state.pendingRolls.length === 0
      && (this.dm.stalled || this.game.turnOwedByDm() !== null);
  }

  async #startAdventure() {
    let outline;
    try {
      outline = await this.dm.prepare(this.state);
    } catch (err) {
      console.error(`[room ${this.id}] could not prepare the adventure:`, err);
      this.game.failStart(err instanceof DmError ? err.message : 'The DM could not prepare the adventure. Try starting again.');
      return;
    }
    this.game.beginPlay(outline.title);
    this.dm.post(openingMessage(this.state));
    this.commit();
    await this.dm.run(this.hooks);
  }

  #enqueue(work, after = () => {}) {
    this.jobs += 1; // counted now, not when the job starts, so `busy` is true at once
    this.#broadcastView();
    this.queue = this.queue.then(async () => {
      try {
        await work();
      } catch (err) {
        const known = err instanceof DmError || err instanceof GameError;
        if (!known) console.error(`[room ${this.id}]`, err);
        this.game.emit('error', { text: known ? err.message : 'Something went wrong on the server. Press Retry.' });
      } finally {
        this.jobs -= 1;
        after();
        this.commit();
      }
    });
    return this.queue;
  }

  #emit(type, data) {
    const event = { seq: ++this.state.seq, type, data, at: Date.now() };
    this.events.push(event);
    this.unsaved.push(event);
  }

  #broadcast(build) {
    for (const client of this.clients) client.send(build(client));
  }

  #broadcastView() {
    this.#broadcast((client) => ({ type: SERVER.UPDATE, events: [], view: this.view(client.playerId) }));
  }
}

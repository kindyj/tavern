// Creates rooms, loads saved ones on demand, and keeps live ones in memory.

import { randomInt } from 'node:crypto';
import { Room } from './room.js';
import { createRoomState, TONES } from '../game/state.js';
import { GameError } from '../game/engine.js';
import { DmSession } from '../dm/session.js';

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes
const ID_LENGTH = 8;
const MAX_THEME = 200;
const HOUR_MS = 60 * 60 * 1000;
const IDLE_MS = 30 * 60 * 1000;

export class RoomManager {
  /**
   * @param {object} deps
   * @param {number} [deps.maxRoomsPerHour] tables that may be opened per hour, across everyone.
   *   Every table can spend model budget, and anyone who can reach the server can open one.
   */
  constructor({ store, llm, dice, prices, maxCallsPerRoom = Infinity, maxRoomsPerHour = Infinity, now = Date.now }) {
    this.deps = { store, llm, dice, prices, maxCallsPerRoom };
    this.maxRoomsPerHour = maxRoomsPerHour;
    this.now = now;
    this.rooms = new Map();
    this.created = []; // times of recent creations
  }

  create({ theme, tone }) {
    if (!TONES.includes(tone)) throw new GameError('Pick a tone: family or standard.');
    const now = this.now();
    this.created = this.created.filter((at) => now - at < HOUR_MS);
    if (this.created.length >= this.maxRoomsPerHour) {
      throw new GameError('Too many tables have been opened in the last hour. Try again later.');
    }
    this.created.push(now);
    this.#evictIdle();

    const id = Array.from({ length: ID_LENGTH }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');
    const state = createRoomState({ roomId: id, theme: String(theme ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_THEME), tone });
    const dmData = DmSession.emptyData();
    this.deps.store.createRoom(id, state, dmData);
    const room = new Room({ id, state, dmData, events: [], ...this.deps });
    this.rooms.set(id, room);
    return room;
  }

  /** The live room, loading it from storage if needed. Null when it does not exist. */
  get(id) {
    if (typeof id !== 'string') return null;
    const live = this.rooms.get(id);
    if (live) return live;
    const saved = this.deps.store.loadRoom(id);
    if (!saved) return null;
    const room = new Room({ id, state: saved.state, dmData: saved.dm, events: this.deps.store.loadEvents(id), ...this.deps });
    // The server stopped while the adventure was being written: let the host start again.
    if (room.state.phase === 'generating') {
      room.game.failStart('The server restarted while the adventure was being prepared. Press Start again.');
      room.commit();
    }
    this.rooms.set(id, room);
    return room;
  }

  // Rooms are saved after every change, so one nobody is using can leave memory
  // and be loaded again when someone returns.
  #evictIdle() {
    const now = this.now();
    for (const [id, room] of this.rooms) {
      if (room.clients.size === 0 && !room.busy && now - room.lastActive > IDLE_MS) this.rooms.delete(id);
    }
  }
}

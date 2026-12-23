// Everything that is saved: room snapshots, the event log and seat tokens.

import { createHash, randomBytes } from 'node:crypto';

const hash = (token) => createHash('sha256').update(token).digest('hex');

export function createStore(db) {
  const insertRoom = db.prepare('INSERT INTO rooms (id, created_at, updated_at, state, dm) VALUES (?, ?, ?, ?, ?)');
  const updateRoom = db.prepare('UPDATE rooms SET updated_at = ?, state = ?, dm = ? WHERE id = ?');
  const selectRoom = db.prepare('SELECT state, dm FROM rooms WHERE id = ?');
  const insertEvent = db.prepare('INSERT INTO events (room_id, seq, type, data, at) VALUES (?, ?, ?, ?, ?)');
  const selectEvents = db.prepare('SELECT seq, type, data, at FROM events WHERE room_id = ? ORDER BY seq');
  const insertSeat = db.prepare('INSERT INTO seats (token_hash, room_id, player_id) VALUES (?, ?, ?)');
  const selectSeat = db.prepare('SELECT player_id FROM seats WHERE token_hash = ? AND room_id = ?');

  return {
    createRoom(id, state, dm) {
      const now = Date.now();
      insertRoom.run(id, now, now, JSON.stringify(state), JSON.stringify(dm));
    },

    /** Save the snapshot and any new events together, or not at all. */
    save(id, state, dm, newEvents) {
      db.exec('BEGIN');
      try {
        updateRoom.run(Date.now(), JSON.stringify(state), JSON.stringify(dm), id);
        for (const e of newEvents) insertEvent.run(id, e.seq, e.type, JSON.stringify(e.data), e.at);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },

    loadRoom(id) {
      const row = selectRoom.get(id);
      if (!row) return null;
      return { state: JSON.parse(row.state), dm: JSON.parse(row.dm) };
    },

    loadEvents(id) {
      return selectEvents.all(id).map((r) => ({ seq: r.seq, type: r.type, data: JSON.parse(r.data), at: r.at }));
    },

    /** Create a seat and return its token. The token is shown to the player once. */
    createSeat(roomId, playerId) {
      const token = randomBytes(24).toString('base64url');
      insertSeat.run(hash(token), roomId, playerId);
      return token;
    },

    /** The player id a token seats in this room, or null. */
    findSeat(roomId, token) {
      if (typeof token !== 'string' || token.length === 0) return null;
      return selectSeat.get(hash(token), roomId)?.player_id ?? null;
    },
  };
}

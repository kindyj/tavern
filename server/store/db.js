// SQLite, through Node's built-in driver.

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS rooms (
    id         TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    state      TEXT NOT NULL,   -- game state snapshot (JSON)
    dm         TEXT NOT NULL    -- DM session: outline, conversation, paused turn (JSON)
  );
  CREATE TABLE IF NOT EXISTS events (
    room_id TEXT NOT NULL REFERENCES rooms(id),
    seq     INTEGER NOT NULL,
    type    TEXT NOT NULL,
    data    TEXT NOT NULL,
    at      INTEGER NOT NULL,
    PRIMARY KEY (room_id, seq)
  );
  CREATE TABLE IF NOT EXISTS seats (
    token_hash TEXT PRIMARY KEY, -- SHA-256 of the seat token; the token itself is never stored
    room_id    TEXT NOT NULL REFERENCES rooms(id),
    player_id  TEXT NOT NULL
  );
`;

/** Open (and create if needed) the database. Pass ':memory:' for tests. */
export function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

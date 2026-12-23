// The wire protocol between a client and the server. Any client (the web page
// today, a phone app later) speaks exactly this.
//
// HTTP (JSON)
//   GET  /api/pregens              → [{ classId, className, blurb, maxHp, ac, ... }]
//   POST /api/rooms                { theme, tone, name, classId, description }
//                                  → { roomId, playerId, token }   (creates the room and seats the host)
//   GET  /api/rooms/:id            → { roomId, phase, theme, tone, title, players: [{ name, className }], full }
//   POST /api/rooms/:id/join       { name, classId, description } → { playerId, token }
//   Errors: { error: string } with a 4xx status.
//
// WebSocket at /ws (JSON text frames)
//   The first frame from the client must be HELLO. The token is the seat token
//   from create/join; it is the only credential, so clients keep it private.

/** Client → server. */
export const CLIENT = {
  HELLO: 'hello',         // { type, roomId, token }
  START: 'start',         // { type }                 host only, in the lobby
  SAY: 'say',             // { type, text }           what your character does
  ROLL: 'roll',           // { type, rollId }         press Roll on a roll addressed to you (the host may roll for anyone)
  SKIP_TURN: 'skip_turn', // { type }                 host only, in combat
  NOTES: 'notes',         // { type, text }           replace your private notes (up to 4,000 characters)
  RETRY: 'retry',         // { type }                 ask the DM to carry on; allowed while view.canRetry is true
};

/** Server → client. */
export const SERVER = {
  SNAPSHOT: 'snapshot',   // { type, events: Event[], view: View }   sent once after HELLO
  UPDATE: 'update',       // { type, events: Event[], view: View }   new events (may be empty) and the current view
  DM_DELTA: 'dm_delta',   // { type, text }   narration as it is written; replaced by a 'narration' event when complete
  ERROR: 'error',         // { type, message } your last action was not allowed
};

// Event: { seq, type, data, at }. Types and their data:
//   joined          { playerId, name, className }
//   phase           { phase, title? }
//   scene           { title }
//   said            { playerId, name, text }
//   narration       { text }
//   roll_requested  { rollId, characterId, name, label, reason }
//   roll            { actor, label, rolls, natural, bonus, total, target, outcome, auto?, rollId? }
//   damage          { targetId, name, amount, damageType, status, hp?, maxHp? }
//   heal            { targetId, name, amount, hp, maxHp }
//   combat          { started?, enemies?, ended? }
//   turn            { round, id, name, kind }
//   note            { text }
//   error           { text }
//   ended           { outcome, epilogue }
//
// View: see game/view.js. It is the whole visible table as of now, so a client
// can render from the latest view alone and use events only for the log.

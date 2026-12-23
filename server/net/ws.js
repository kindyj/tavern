// The WebSocket side: one connection per seated player per room.

import { WebSocketServer } from 'ws';
import { GameError } from '../game/engine.js';
import { CLIENT, SERVER } from './protocol.js';

const HELLO_TIMEOUT_MS = 10_000;
const PING_INTERVAL_MS = 30_000;

export function attachWebSocket(server, { manager, store }) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

  wss.on('connection', (socket) => {
    let room = null;
    let playerId = null;
    let detach = null;
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });

    const send = (message) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
    };
    const helloTimer = setTimeout(() => socket.close(4000, 'no hello'), HELLO_TIMEOUT_MS);

    socket.on('message', (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return send({ type: SERVER.ERROR, message: 'That message could not be read.' });
      }
      if (!message || typeof message.type !== 'string') return;

      if (!room) {
        if (message.type !== CLIENT.HELLO) return;
        const found = manager.get(message.roomId);
        const seat = found ? store.findSeat(found.id, message.token) : null;
        if (!seat) {
          send({ type: SERVER.ERROR, message: 'You are not seated at this table.' });
          return socket.close(4001, 'no seat');
        }
        clearTimeout(helloTimer);
        room = found;
        playerId = seat;
        detach = room.attach({ playerId, send });
        return;
      }

      try {
        // The DM's answer arrives later as updates; only the immediate refusal is reported here.
        room.intent(playerId, message);
      } catch (err) {
        if (err instanceof GameError) return send({ type: SERVER.ERROR, message: err.message });
        console.error(err);
        send({ type: SERVER.ERROR, message: 'Something went wrong on the server.' });
      }
    });

    socket.on('close', () => {
      clearTimeout(helloTimer);
      detach?.();
    });
    socket.on('error', () => socket.terminate());
  });

  // Drop connections that have silently gone away.
  const pinger = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.isAlive) {
        socket.terminate();
        continue;
      }
      socket.isAlive = false;
      socket.ping();
    }
  }, PING_INTERVAL_MS);
  wss.on('close', () => clearInterval(pinger));

  return wss;
}

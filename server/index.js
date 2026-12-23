// Composition root: build each part once and hand it to the parts that need it.

import http from 'node:http';
import os from 'node:os';
import { loadConfig } from './config.js';
import { openDb } from './store/db.js';
import { createStore } from './store/store.js';
import { createDice } from './rules/dice.js';
import { createFakeLlm } from './dm/fake.js';
import { RoomManager } from './room/manager.js';
import { createApp } from './net/http.js';
import { attachWebSocket } from './net/ws.js';

const config = loadConfig();
const store = createStore(openDb(config.dbPath));

let llm;
if (config.fake) {
  llm = createFakeLlm();
} else {
  // Imported only when needed so the demo runs without the SDK being configured.
  const { createAnthropicLlm } = await import('./dm/anthropic.js');
  llm = createAnthropicLlm(config);
}

const manager = new RoomManager({
  store,
  llm,
  dice: createDice(),
  prices: config.prices,
  maxCallsPerRoom: config.maxCallsPerRoom,
  maxRoomsPerHour: config.maxRoomsPerHour,
});
const server = http.createServer(createApp({ manager, webDir: config.webDir }));
attachWebSocket(server, { manager, store });

server.listen(config.port, config.host, () => {
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => `http://${n.address}:${config.port}`);
  console.log(`Tavern is running: http://localhost:${config.port}`);
  if (lan.length > 0) console.log(`On your network:    ${lan.join('  ')}`);
  console.log(config.fake
    ? 'DM: scripted demo (no AI). Start without --fake to use the real model.'
    : `DM: ${config.model}, effort ${config.effort}${process.env.ANTHROPIC_API_KEY ? '' : '  (warning: ANTHROPIC_API_KEY is not set)'}`);
});

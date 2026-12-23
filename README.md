# Tavern (working title)

An AI dungeon master for a small table. Describe an adventure in a line, pick one of four level 1 characters, and play a one-shot of about an hour. Friends join with a link. 5E compatible.

The server keeps the character sheets and rolls every die; the model tells the story and can change the game only through tools the server runs. Players press Roll for their own rolls and everyone sees the result.

**Status:** first version. It runs on your own computer for people on your home network. One to four players, text only, no accounts, no map.

## Run it

Needs Node 22.13 or later.

```bash
npm install
npm run demo        # a scripted DM, no AI and no key: for trying the interface
```

To play with the real DM:

```bash
powershell -ExecutionPolicy Bypass -File scripts\set-key.ps1   # asks for your Anthropic key (hidden) and writes it to .env
npm start
```

Open http://localhost:8787. The server also prints the address other devices on your network can use.

Use a key made for this project, with a monthly spend limit set in the Claude Console. `.env` is ignored by git. On other systems, copy `.env.example` to `.env` and fill in `ANTHROPIC_API_KEY`; the other settings there (port, spending caps) are optional.

```bash
npm test            # rules, engine, and whole adventures played against the scripted DM
npm run smoke       # a short live game against the real model; prints the transcript and the cost
```

## How it is built

```
server/
  rules/    pure SRD maths: dice, checks, attacks, death saves, and the data (pregens, monsters, spells)
  game/     one table's state, every action that may change it, and what each player may see
  dm/       the AI dungeon master: prompt, hidden outline, tools, the turn loop, real and scripted model clients
  room/     a live table: runs actions one at a time, saves, tells the clients
  store/    SQLite: a state snapshot per room, an append-only event log, hashed seat tokens
  net/      HTTP routes, the WebSocket, and the protocol both speak (net/protocol.js)
web/        the client: plain HTML, CSS and JavaScript modules, no build step
test/       node --test
```

Three rules hold the design together:

1. **Rules code is pure.** Nothing under `rules/` or `game/` touches the network, the database or the model, and all randomness comes through one `dice` object, so tests script exact rolls.
2. **The model acts only through tools.** `dm/tools.js` is the complete list. Each one is a thin call into `game/engine.js`, which refuses anything the rules do not allow.
3. **The client is a view.** It renders the latest view the server sends and posts intents. `net/protocol.js` documents every message, so another client can replace the web page.

A DM turn can pause while a player presses Roll. Everything needed to resume is saved with the room, so a table survives a server restart mid-turn.

## What is simplified

Four pregenerated level 1 characters, a short list of spells and monsters, one attack per turn, zones in place of a grid, no conditions, no levelling. Monsters make plain attacks only. See `server/rules/data/`.

## Licence

Code: [GNU AGPL v3](LICENSE).

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

This project is not affiliated with or endorsed by Wizards of the Coast.

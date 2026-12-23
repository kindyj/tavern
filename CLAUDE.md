# Tavern (working title; folder `DnD`)

AI dungeon master for small tables. Node 22.13+, ESM, plain JavaScript, no build step. Read `README.md` for the layout and `server/net/protocol.js` for the wire protocol.

## Commands

- `npm test`: the whole suite (`node --test`). Run it before every commit.
- `npm run demo`: the server with the scripted DM (`server/dm/fake.js`). Use this to check the interface; it needs no key and spends nothing.
- `npm start`: the server with the real model. Needs `ANTHROPIC_API_KEY` in `.env`.
- `npm run smoke`: a short live game against the real model. It spends real money, so ask before running it.

## Rules for changes

- **Name and branding.** The product must not use "Dungeons & Dragons" or "D&D" in its name, pages or marketing: the SRD licence (CC-BY-4.0) does not cover those trademarks. "5E compatible" is allowed. Use only content that is in SRD 5.2.1, and check new monster or spell numbers against the PDF at https://www.dndbeyond.com/srd, not from memory.
- **The server owns truth.** Dice, Hit Points, inventory and initiative change only inside `server/game/engine.js`. To let the model do something new, add a tool in `server/dm/tools.js` that calls an engine method; never let model text set a number.
- **Keep `rules/` and `game/` pure.** No network, database, clock-dependent logic or model calls there. Randomness comes only through the `dice` object passed in, so tests can use `scriptedDice` and `seededDice`.
- **The DM conversation is append-only.** `server/dm/session.js` never edits or removes a message already sent: the model's reasoning blocks are valid only for the exact history that produced them, and tool results must be the very next message after the reply that asked for them.
- **The system prompt must not change during an adventure.** It is built once in `DmSession.prepare` and stored. Anything that varies (Hit Points, turn order) goes in tool results or the state line on player messages, or the prompt cache misses on every call.
- **Nothing hidden reaches a client.** The outline and the DM conversation stay in `room.dm.data`; clients get only `game/view.js` output and events. Render player and model text with `textContent` (the `el()` helper), never `innerHTML`.
- **A new client-visible message or event goes in `server/net/protocol.js` first.** A phone app is planned against that file.
- **The scripted DM must keep finishing an adventure.** `test/oneshot.test.js` plays whole games through it; when you add a tool or change a tool result's wording that `fake.js` reads (`SUCCESS`, `MISS`), update the fake too.

## Model usage

The DM uses `claude-opus-5-6` through `@anthropic-ai/sdk`. Before changing `server/dm/anthropic.js`, load the `claude-api` skill and check the installed SDK's types: request shapes for thinking, tool choice and structured output differ by model generation.

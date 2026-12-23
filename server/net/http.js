// The HTTP side: static pages and the few JSON routes around creating and
// joining a room. Everything during play goes over the WebSocket.

import express from 'express';
import path from 'node:path';
import { GameError } from '../game/engine.js';
import { MAX_PLAYERS } from '../game/state.js';
import { PREGENS } from '../rules/data/pregens.js';
import { findPower } from '../rules/data/powers.js';

function pregenCards() {
  return PREGENS.map((p) => ({
    classId: p.classId,
    className: p.className,
    blurb: p.blurb,
    maxHp: p.hitDie + Math.floor((p.abilities.con - 10) / 2),
    ac: p.ac,
    attacks: p.attacks.map((a) => a.name),
    powers: p.powers.map((id) => findPower(id).name),
  }));
}

export function createApp({ manager, webDir }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    // The pages load only their own scripts and talk only to this server.
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '10kb' }));

  app.get('/api/pregens', (req, res) => res.json(pregenCards()));

  app.post('/api/rooms', (req, res) => {
    const { theme, tone, name, classId, description } = req.body ?? {};
    const room = manager.create({ theme, tone });
    const seat = room.join({ name, classId, description });
    res.status(201).json({ roomId: room.id, ...seat });
  });

  app.get('/api/rooms/:id', (req, res) => {
    const room = manager.get(req.params.id);
    if (!room) return res.status(404).json({ error: 'No table with that link.' });
    const s = room.state;
    res.json({
      roomId: s.roomId,
      phase: s.phase,
      theme: s.theme,
      tone: s.tone,
      title: s.title,
      players: Object.values(s.characters).map((c) => ({ name: c.name, className: c.className })),
      full: Object.keys(s.players).length >= MAX_PLAYERS,
    });
  });

  app.post('/api/rooms/:id/join', (req, res) => {
    const room = manager.get(req.params.id);
    if (!room) return res.status(404).json({ error: 'No table with that link.' });
    const { name, classId, description } = req.body ?? {};
    res.status(201).json(room.join({ name, classId, description }));
  });

  app.get('/r/:id', (req, res) => res.sendFile(path.join(webDir, 'room.html')));
  app.use(express.static(webDir, { extensions: ['html'] }));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof GameError) return res.status(400).json({ error: err.message });
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      return res.status(400).json({ error: 'That request could not be read.' });
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}

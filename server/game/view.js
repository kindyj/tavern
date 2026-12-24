// What a client is allowed to see. The hidden outline and the DM's
// conversation never pass through here, and enemy Hit Points are reduced to a
// word.

import { POWERS } from '../rules/data/powers.js';

// A sheet as a client shows it: spell and ability ids become what a player
// needs to read (name, what it costs, what it does).
function sheetView(character) {
  return {
    ...character,
    powers: character.powers.map((id) => {
      const power = POWERS[id];
      const cost = power.cost === 'cantrip' ? 'at will' : power.cost === 'slot' ? 'spell slot' : 'limited use';
      return { id, name: power.name, cost, text: power.text };
    }),
  };
}

export function publicView(state, { playerId = null, busy = false, canRetry = false, connected = new Set(), usage = null } = {}) {
  const order = state.combat
    ? state.combat.order
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.kind === 'pc' || state.monsters[entry.id]?.dead === false)
        .map(({ entry, index }) => ({
          id: entry.id,
          kind: entry.kind,
          name: (entry.kind === 'pc' ? state.characters[entry.id] : state.monsters[entry.id]).name,
          current: index === state.combat.turn,
        }))
    : [];

  return {
    roomId: state.roomId,
    phase: state.phase,
    theme: state.theme,
    tone: state.tone,
    title: state.title,
    hostId: state.hostId,
    you: playerId,
    suggestions: state.phase === 'playing' ? state.suggestions ?? [] : [], // actions the DM suggests; send one as an ordinary `say`
    notes: state.players[playerId]?.notes ?? '', // yours alone; other players' notes are never sent
    busy,
    canRetry, // the DM owes a reply and is not writing one: offer a Retry button
    players: Object.values(state.players).map((p) => ({
      id: p.id, name: p.name, characterId: p.characterId, connected: connected.has(p.id),
    })),
    characters: Object.values(state.characters).map(sheetView),
    enemies: Object.values(state.monsters).filter((m) => !m.dead).map((m) => ({
      id: m.id, name: m.name, zone: m.zone, status: m.hp === m.maxHp ? 'unhurt' : m.hp / m.maxHp > 0.5 ? 'hurt' : 'bloodied',
    })),
    combat: state.combat ? { round: state.combat.round, order } : null,
    scene: { title: state.scene.title, zones: state.scene.zones },
    pendingRolls: state.pendingRolls.map((r) => ({
      id: r.id, playerId: r.playerId, characterId: r.characterId, label: r.label, reason: r.reason,
    })),
    outcome: state.outcome,
    epilogue: state.epilogue,
    // Only the host sees what the session has cost.
    usage: playerId && playerId === state.hostId ? usage : null,
  };
}

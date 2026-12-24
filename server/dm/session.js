// The DM's turn loop for one table.
//
// A turn runs: model reply → run its tool calls in order → send the results
// back → repeat until the model stops calling tools. The loop can pause in the
// middle, because some tools wait for a player to press Roll. Everything
// needed to resume is in `data`, which is plain JSON saved with the room, so a
// paused or interrupted turn survives a server restart.
//
// The conversation is append-only. The model's reasoning blocks are tied to
// the exact history that produced them, so messages are never edited or
// removed once sent, and tool results are always the very next message after
// the reply that asked for them.
//
// Taking input (post, acceptRoll) is synchronous and separate from running the
// model (run), so the caller can save an action and its place in the
// conversation in one step.

import { TOOLS, executeTool, resumeTool } from './tools.js';
import { buildOutlineRequest, normalizeOutline } from './outline.js';
import { buildSystemPrompt } from './prompt.js';
import { DmError } from './llm.js';
import { splitChoices } from './choices.js';

const MAX_STEPS = 30; // model calls in one run; a full round of combat needs about ten
const MAX_SCHEMA_RETRIES = 2;
const MAX_NUDGES = 2; // reminders per run when the model stops while it still owes a turn

export class DmSession {
  /**
   * @param {{ llm: import('./llm.js').LlmClient, data?: object, maxCalls?: number }} deps
   *   maxCalls caps model calls over the whole adventure, so a runaway table cannot spend without limit.
   */
  constructor({ llm, data, maxCalls = Infinity }) {
    this.llm = llm;
    this.data = data ?? DmSession.emptyData();
    this.maxCalls = maxCalls;
    this.running = false;
  }

  static emptyData() {
    return {
      outline: null,
      system: null,
      messages: [],
      // While tool calls from one model reply are being worked through:
      // { calls: [{ id, name, input, notes? }], results: [tool_result], cursor, awaiting: rollId | null }
      pending: null,
      // Messages that arrived while a reply was being written or tool calls
      // were pending. They join the conversation at the next safe point.
      inbox: [],
      usage: { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    };
  }

  /** Write the hidden outline and fix the system prompt for this adventure. */
  async prepare(state) {
    const { outline, usage } = await this.llm.generateOutline(buildOutlineRequest(state));
    this.#count(usage);
    this.data.outline = normalizeOutline(outline);
    this.data.system = buildSystemPrompt(state, this.data.outline);
    return this.data.outline;
  }

  /** Hand the DM a message to answer. Does not call the model: follow with run(). */
  post(content) {
    if (this.running || this.data.pending) this.data.inbox.push(content);
    else this.data.messages.push({ role: 'user', content });
  }

  /**
   * Record the outcome of the roll this turn was waiting for. Does not call
   * the model: follow with run(). Returns false if no turn was waiting on it.
   */
  acceptRoll(rollId, rollResult, game) {
    const p = this.data.pending;
    if (!p || p.awaiting !== rollId) return false;
    p.awaiting = null;
    this.#record(p, resumeTool(game, p.calls[p.cursor], rollResult));
    return true;
  }

  /** True when the DM owes a reply and nothing is producing it (after an error or a restart). */
  get stalled() {
    if (this.running) return false;
    if (this.data.pending) return !this.data.pending.awaiting;
    return this.data.inbox.length > 0 || this.data.messages.at(-1)?.role === 'user';
  }

  /**
   * Run until the DM has nothing more to do right now.
   * @typedef {{ game: import('../game/engine.js').Game, onText(delta: string): void, checkpoint(): void }} Hooks
   * @param {Hooks} hooks
   * @returns {Promise<'done' | 'waiting' | 'ended'>} 'waiting' means a player must roll.
   */
  async run(hooks) {
    if (this.running) return 'done'; // the run in progress will pick up anything new
    this.running = true;
    try {
      return await this.#loop(hooks);
    } finally {
      this.running = false;
    }
  }

  async #loop(hooks) {
    const { game } = hooks;
    let schemaRetries = 0;
    let nudges = 0;
    for (let step = 0; step < MAX_STEPS; step++) {
      if (this.data.pending && !this.#drain(hooks)) return 'waiting';
      if (game.state.phase === 'ended') return 'ended';
      this.#flushInbox();

      if (this.data.messages.at(-1)?.role !== 'user') {
        // The model has stopped. That is right unless the game is waiting on
        // it (an enemy's turn), in which case say so rather than leave the
        // table stuck.
        const owed = game.turnOwedByDm();
        if (!owed || nudges++ >= MAX_NUDGES) return 'done';
        this.data.messages.push({ role: 'user', content: owed });
      }
      hooks.checkpoint();

      if (this.data.usage.calls >= this.maxCalls) {
        throw new DmError('This table has used all the DM replies allowed for one adventure.');
      }
      const reply = await this.llm.streamTurn(
        { system: this.data.system, tools: TOOLS, messages: this.data.messages },
        { onText: hooks.onText, state: game.state },
      );
      this.#count(reply.usage);
      const calls = reply.content.filter((b) => b.type === 'tool_use');

      switch (reply.stop_reason) {
        case 'tool_use':
        case 'end_turn':
        case 'stop_sequence':
          if (reply.content.length === 0) throw new DmError('The DM had nothing to say. Press Retry.');
          this.#accept(reply, hooks);
          if (reply.stop_reason === 'tool_use' && calls.length > 0) {
            this.data.pending = {
              calls: calls.map((b) => ({ id: b.id, name: b.name, input: b.input })),
              results: [],
              cursor: 0,
              awaiting: null,
            };
          }
          hooks.checkpoint();
          break;
        case 'max_tokens':
          // A reply cut off mid tool call may hold a truncated call: never run it.
          if (calls.length > 0) throw new DmError('The DM ran out of room mid-thought. Press Retry.');
          this.#accept(reply, hooks);
          hooks.checkpoint();
          return 'done';
        case 'schema_enforcement_failed':
          // The reply did not match the tool schemas. Discard it and ask again.
          if (++schemaRetries > MAX_SCHEMA_RETRIES) throw new DmError('The DM could not form a valid action. Press Retry.');
          break;
        case 'refusal':
          throw new DmError('The DM would not continue with that. Try a different action.');
        default:
          throw new DmError(`The DM stopped unexpectedly (${reply.stop_reason}). Press Retry.`);
      }
    }
    throw new DmError('The DM took too many steps on one turn and was stopped. Press Retry to carry on.');
  }

  // Keep the reply in the conversation and show its narration to the table.
  #accept(reply, { game }) {
    this.data.messages.push({ role: 'assistant', content: reply.content });
    const text = reply.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
    const { narration, choices } = splitChoices(text);
    if (narration) game.emit('narration', { text: narration });
    // Suggestions count only when the DM has stopped to wait for the players.
    const waiting = reply.stop_reason !== 'tool_use' || !reply.content.some((b) => b.type === 'tool_use');
    game.setSuggestions(waiting ? choices : []);
  }

  #flushInbox() {
    for (const content of this.data.inbox) this.data.messages.push({ role: 'user', content });
    this.data.inbox = [];
  }

  /**
   * Work through the pending tool calls in order. Returns false when one is
   * waiting on a player; true when all are done and their results are queued
   * for the model as a single message.
   */
  #drain(hooks) {
    const p = this.data.pending;
    while (p.cursor < p.calls.length) {
      if (p.awaiting) return false;
      // Once the adventure is over, later calls in the same reply no longer apply.
      const out = hooks.game.state.phase === 'ended'
        ? { result: 'Skipped: the adventure is over.' }
        : executeTool(hooks.game, p.calls[p.cursor]);
      this.#record(p, out);
      hooks.checkpoint();
    }
    this.data.messages.push({ role: 'user', content: p.results });
    this.data.pending = null;
    hooks.checkpoint();
    return true;
  }

  #record(p, out) {
    if (out.pending) {
      p.awaiting = out.pending;
      return;
    }
    const call = p.calls[p.cursor];
    const block = { type: 'tool_result', tool_use_id: call.id, content: out.result };
    if (out.isError) block.is_error = true;
    p.results.push(block);
    p.cursor += 1;
  }

  #count(usage) {
    if (!usage) return;
    const u = this.data.usage;
    u.calls += 1;
    u.input += usage.input_tokens ?? 0;
    u.output += usage.output_tokens ?? 0;
    u.cacheRead += usage.cache_read_input_tokens ?? 0;
    u.cacheWrite += usage.cache_creation_input_tokens ?? 0;
  }
}

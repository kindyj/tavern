// The contract between the DM turn loop and whatever produces the DM's words.
// Two implementations exist: anthropic.js (the real model) and fake.js (a
// scripted DM for tests and for running the app without credentials).

/**
 * @typedef {object} LlmUsage
 * @property {number} [input_tokens]
 * @property {number} [output_tokens]
 * @property {number} [cache_read_input_tokens]
 * @property {number} [cache_creation_input_tokens]
 */

/**
 * @typedef {object} LlmReply
 * @property {Array<object>} content  content blocks in the Messages API shape
 *   (text, tool_use, thinking). Stored and sent back unchanged.
 * @property {string} stop_reason     end_turn | tool_use | max_tokens | refusal | ...
 * @property {LlmUsage} usage
 */

/**
 * @typedef {object} LlmClient
 * @property {(request: { system: string, prompt: string, schema: object }) => Promise<{ outline: object, usage: LlmUsage }>} generateOutline
 *   Returns JSON matching `schema`.
 * @property {(request: { system: string, tools: object[], messages: object[] },
 *             options: { onText: (delta: string) => void, state: object }) => Promise<LlmReply>} streamTurn
 *   One model call. `onText` receives narration as it is written. `state` is
 *   the room state, for the fake client and for logging; the real client
 *   ignores it.
 */

/** A DM failure with a message fit to show the table. */
export class DmError extends Error {}

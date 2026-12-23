// The real DM: Claude through the official SDK.

import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { DmError } from './llm.js';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MAX_TOKENS = 16000;

/**
 * @param {{ model: string, effort: string, fallbacks: boolean }} config
 * @returns {import('./llm.js').LlmClient}
 */
export function createAnthropicLlm(config) {
  // Credentials come from the environment (ANTHROPIC_API_KEY in .env).
  const client = new Anthropic();

  return {
    async generateOutline({ system, prompt, schema }) {
      // Structured output can occasionally fail to match the schema; one more
      // attempt usually succeeds.
      for (let attempt = 0; ; attempt++) {
        try {
          const response = await client.messages.parse({
            model: config.model,
            max_tokens: MAX_TOKENS,
            system,
            messages: [{ role: 'user', content: prompt }],
            output_config: { effort: config.effort, format: jsonSchemaOutputFormat(schema) },
          });
          if (response.stop_reason === 'end_turn' && response.parsed_output) {
            return { outline: response.parsed_output, usage: response.usage };
          }
          if (attempt >= 1) throw new DmError(`The DM could not prepare the adventure (${response.stop_reason}). Try starting again.`);
        } catch (err) {
          if (err instanceof DmError) throw err;
          if (err instanceof Anthropic.APIError) throw friendly(err);
          if (attempt >= 1) throw new DmError('The DM could not prepare the adventure. Try starting again.');
        }
      }
    },

    async streamTurn({ system, tools, messages }, { onText }) {
      const params = {
        model: config.model,
        max_tokens: MAX_TOKENS,
        // Two cache points: the system prompt (fixed for the whole adventure)
        // and, through the top-level setting, the end of the conversation so far.
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        cache_control: { type: 'ephemeral' },
        output_config: { effort: config.effort },
        tools,
        messages,
      };
      // With fallbacks on, a reply the safety system declines is re-run on
      // another model inside the same request instead of stopping the game.
      // The beta header is sent either way: a saved conversation may already
      // hold a fallback block, which the API accepts only with the header.
      if (config.fallbacks) params.fallbacks = 'default';
      const open = () => client.beta.messages.stream({ ...params, betas: [FALLBACK_BETA] });

      for (let attempt = 0; ; attempt++) {
        try {
          const stream = open();
          stream.on('text', onText);
          const message = await stream.finalMessage();
          return { content: keepAfterFallback(message.content), stop_reason: message.stop_reason, usage: message.usage };
        } catch (err) {
          if (err instanceof Anthropic.APIError) throw friendly(err);
          // Anything else is a dropped connection mid-stream: try once more.
          if (attempt >= 1) throw new DmError('Lost the connection to the DM. Press Retry.');
        }
      }
    },
  };
}

/**
 * When a model declines part-way and another takes over, the reply holds a
 * `fallback` block at the switch. Tool calls and reasoning written before the
 * last switch belong to the model that declined: they must not be run or sent
 * back. Text before it stays.
 */
export function keepAfterFallback(content) {
  const last = content.findLastIndex((block) => block.type === 'fallback');
  if (last === -1) return content;
  const abandoned = new Set(['tool_use', 'thinking', 'redacted_thinking']);
  return content.filter((block, index) => index > last || !abandoned.has(block.type));
}

function friendly(err) {
  if (err instanceof Anthropic.AuthenticationError) {
    return new DmError('The server could not sign in to the AI service. Check ANTHROPIC_API_KEY in the .env file.');
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return new DmError('The AI service refused this key for the configured model.');
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new DmError('The AI service is rate limiting us. Wait a moment, then press Retry.');
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new DmError('Could not reach the AI service. Check the connection, then press Retry.');
  }
  console.error('Anthropic API error', err.status, err.message);
  return new DmError(`The AI service returned an error (${err.status ?? 'unknown'}). Press Retry.`);
}

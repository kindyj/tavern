// Settings, read once at startup from the environment and the command line.

import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// US dollars per million tokens, used only to show the host a running cost
// estimate. These are the Claude Opus 5.6 rates (5-minute cache writes) from
// https://platform.claude.com/docs/en/about-claude/pricing, read 2026-12-23.
// Override in .env if the model or the prices change.
const DEFAULT_PRICES = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };

export function loadConfig(argv = process.argv, env = process.env) {
  try {
    process.loadEnvFile(path.join(ROOT, '.env'));
  } catch {
    // No .env file: settings come from the real environment or the defaults.
  }
  const number = (value, fallback) => (Number.isFinite(Number(value)) && value !== undefined && value !== '' ? Number(value) : fallback);
  return {
    port: number(env.PORT, 8787),
    host: env.HOST ?? '0.0.0.0', // reachable from the home network
    dbPath: env.DB_PATH ?? path.join(ROOT, 'data', 'tavern.db'),
    webDir: path.join(ROOT, 'web'),
    fake: argv.includes('--fake') || env.DM_FAKE === '1',
    model: env.DM_MODEL ?? 'claude-opus-5-6',
    effort: env.DM_EFFORT ?? 'medium',
    fallbacks: env.DM_FALLBACKS !== 'off',
    // Spending guards. A one-hour adventure makes roughly 150 model calls.
    maxCallsPerRoom: number(env.MAX_DM_CALLS_PER_ROOM, 400),
    maxRoomsPerHour: number(env.MAX_ROOMS_PER_HOUR, 20),
    prices: {
      input: number(env.PRICE_INPUT, DEFAULT_PRICES.input),
      output: number(env.PRICE_OUTPUT, DEFAULT_PRICES.output),
      cacheRead: number(env.PRICE_CACHE_READ, DEFAULT_PRICES.cacheRead),
      cacheWrite: number(env.PRICE_CACHE_WRITE, DEFAULT_PRICES.cacheWrite),
    },
  };
}

/** Estimated cost in dollars of the model usage so far. */
export function estimateCost(usage, prices) {
  const perMillion = usage.input * prices.input + usage.output * prices.output
    + usage.cacheRead * prices.cacheRead + usage.cacheWrite * prices.cacheWrite;
  return perMillion / 1_000_000;
}

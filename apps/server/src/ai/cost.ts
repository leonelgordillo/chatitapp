/** Token counts for one attempt at a reply (the requested model, or a fallback model after a refusal). */
export interface AttemptUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
}

/** US dollars per million tokens. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
}

// The requested model, and the models the API may fall back to when it declines.
// Check https://platform.claude.com/docs/en/about-claude/pricing when models change.
const PRICES: [model: string, price: Price][] = [
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8 }],
  ['claude-opus-5', { input: 5, output: 25, cacheRead: 0.5, cacheWrite5m: 6.25, cacheWrite1h: 10 }],
  ['claude-opus-4-8', { input: 5, output: 25, cacheRead: 0.5, cacheWrite5m: 6.25, cacheWrite1h: 10 }],
];

/** Anything else is priced high, so the spending limits err on the safe side. */
const UNKNOWN_MODEL: Price = { input: 10, output: 50, cacheRead: 1, cacheWrite5m: 12.5, cacheWrite1h: 20 };

export function priceOf(model: string): Price {
  // Longest match first, so "claude-opus-5-5" isn't priced as "claude-opus-5".
  let best: Price | undefined;
  let bestLength = 0;
  for (const [name, price] of PRICES) {
    if ((model === name || model.startsWith(`${name}-`)) && name.length > bestLength) {
      best = price;
      bestLength = name.length;
    }
  }
  return best ?? UNKNOWN_MODEL;
}

/** Cost in millionths of a dollar ($/MTok is the same number as µ$/token). */
export function costMicros(attempts: readonly AttemptUsage[]): number {
  let total = 0;
  for (const attempt of attempts) {
    const price = priceOf(attempt.model);
    total +=
      attempt.inputTokens * price.input +
      attempt.outputTokens * price.output +
      attempt.cacheReadTokens * price.cacheRead +
      attempt.cacheWrite5mTokens * price.cacheWrite5m +
      attempt.cacheWrite1hTokens * price.cacheWrite1h;
  }
  return Math.ceil(total);
}

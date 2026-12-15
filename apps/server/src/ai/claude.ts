import Anthropic, { APIError, CredentialsError } from '@anthropic-ai/sdk';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { AttemptUsage } from './cost';
import type { ReplyParams } from './prompt';

export interface GenerateResult {
  /** The reply text. Empty unless the model finished normally. */
  text: string;
  stopReason: string | null;
  /** The model that produced the final message (a fallback model if the first one declined). */
  model: string;
  /** One entry per attempt, for billing. */
  attempts: AttemptUsage[];
}

export interface GenerateOptions {
  signal: AbortSignal;
  /** Called with each piece of text as it streams in. */
  onText: (delta: string) => void;
}

/** Writes a character's reply. The real one calls Claude; tests use a fake. */
export interface ReplyGenerator {
  generate(params: ReplyParams, options: GenerateOptions): Promise<GenerateResult>;
}

/** The part of the SDK client used here, so tests can stand in for it. */
export interface StreamingClient {
  beta: {
    messages: {
      stream(
        params: ReplyParams,
        options?: { signal?: AbortSignal },
      ): { on(event: 'text', listener: (delta: string) => void): unknown; finalMessage(): Promise<BetaMessage> };
    };
  };
}

function cacheWrites(usage: { cache_creation: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null }, total: number) {
  if (usage.cache_creation) {
    return {
      cacheWrite5mTokens: usage.cache_creation.ephemeral_5m_input_tokens,
      cacheWrite1hTokens: usage.cache_creation.ephemeral_1h_input_tokens,
    };
  }
  return { cacheWrite5mTokens: total, cacheWrite1hTokens: 0 };
}

/**
 * Per-attempt usage. With fallbacks, top-level usage covers only the final
 * attempt; usage.iterations lists every attempt, each billed at its own model's rates.
 */
export function attemptsOf(message: BetaMessage): AttemptUsage[] {
  const { usage } = message;
  const iterations = (usage.iterations ?? []).flatMap((it) =>
    it.type === 'message' || it.type === 'fallback_message' ? [it] : [],
  );
  if (iterations.length > 0) {
    return iterations.map((it) => ({
      model: it.model ?? message.model,
      inputTokens: it.input_tokens,
      outputTokens: it.output_tokens,
      cacheReadTokens: it.cache_read_input_tokens,
      ...cacheWrites(it, it.cache_creation_input_tokens),
    }));
  }
  return [
    {
      model: message.model,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      ...cacheWrites(usage, usage.cache_creation_input_tokens ?? 0),
    },
  ];
}

/**
 * Streams a reply from Claude. Credentials come from the environment
 * (ANTHROPIC_API_KEY) or an `ant auth login` profile.
 */
export function claudeGenerator(client?: StreamingClient): ReplyGenerator {
  let resolved = client;
  return {
    async generate(params, { signal, onText }) {
      resolved ??= new Anthropic({ maxRetries: 2, timeout: 60_000 });
      const stream = resolved.beta.messages.stream(params, { signal });
      stream.on('text', (delta) => onText(delta));
      const message = await stream.finalMessage();
      const attempts = attemptsOf(message);
      // A refusal here means every model in the fallback chain declined: drop any partial text.
      if (message.stop_reason !== 'end_turn' && message.stop_reason !== 'stop_sequence') {
        return { text: '', stopReason: message.stop_reason, model: message.model, attempts };
      }
      const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
      return { text, stopReason: message.stop_reason, model: message.model, attempts };
    },
  };
}

export function isCredentialsError(error: unknown): boolean {
  return error instanceof CredentialsError || (error instanceof APIError && (error.status === 401 || error.status === 403));
}

import { TextDecoder } from 'node:util';

/** A tool call as emitted by Ollama. Note: Ollama tool calls have no id. */
export interface OllamaToolCall {
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
  /** Set when the model's argument JSON could not be parsed (e.g. truncated). */
  argsError?: string;
}

export interface OllamaMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** Present on assistant messages that requested tools. */
  tool_calls?: OllamaToolCall[];
  /** Present on tool-result messages so the model can match them. */
  tool_name?: string;
}

/** Tool definition in the OpenAI-compatible shape Ollama expects. */
export interface OllamaTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: unknown;
  };
}

export interface ChatResult {
  content: string;
  /** Reasoning-model output (Ollama puts it in `message.thinking`). */
  thinking: string;
  toolCalls: OllamaToolCall[];
  doneReason: string;
}

interface ChatParams {
  model: string;
  messages: OllamaMessage[];
  tools: OllamaTool[];
  temperature: number;
  numCtx?: number;
  /** Called with each text fragment as it streams in. */
  onText?: (delta: string) => void;
}

const LIST_TIMEOUT_MS = 10_000;

/** Raised when a request is aborted by the idle timeout. */
export class OllamaTimeoutError extends Error {}

/** Minimal client for a local Ollama server. Talks only to localhost. */
export class OllamaClient {
  constructor(
    private readonly baseUrl: string,
    private readonly idleTimeoutMs: number = 300_000,
  ) {}

  /** Return the list of installed model tags, or throw if Ollama is down. */
  async listModels(): Promise<string[]> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
    } catch (e) {
      throw new Error((e as Error).message);
    }
    if (!res.ok) throw new Error(`Ollama responded with HTTP ${res.status}.`);
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }

  /**
   * Run one chat completion with tools. Streams text via `onText` and returns
   * the assembled content plus any tool calls the model requested. Aborts if
   * the stream stalls for longer than the configured idle timeout.
   */
  async chat(params: ChatParams): Promise<ChatResult> {
    const body = {
      model: params.model,
      messages: params.messages,
      tools: params.tools,
      stream: true,
      options: {
        temperature: params.temperature,
        ...(params.numCtx ? { num_ctx: params.numCtx } : {}),
      },
    };

    const ac = new AbortController();
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const armIdle = (): void => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => ac.abort(), this.idleTimeoutMs);
    };
    const disarmIdle = (): void => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
    };

    let res: Response;
    try {
      armIdle();
      res = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ac.signal,
      });
    } catch (e) {
      disarmIdle();
      if (ac.signal.aborted) {
        throw new OllamaTimeoutError(
          `Ollama did not respond within ${Math.round(this.idleTimeoutMs / 1000)}s — aborted.`,
        );
      }
      throw new Error(
        `Cannot reach Ollama at ${this.baseUrl}. Is it running? Start it with "ollama serve". (${(e as Error).message})`,
      );
    }

    if (!res.ok || !res.body) {
      disarmIdle();
      const text = await res.text().catch(() => '');
      throw new Error(`Ollama error HTTP ${res.status}: ${text || res.statusText}`);
    }

    let content = '';
    let thinking = '';
    const toolCalls: OllamaToolCall[] = [];
    let doneReason = 'stop';
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      // Ollama streams newline-delimited JSON objects.
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        armIdle(); // reset the idle clock on every received chunk
        buffer += decoder.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          let evt: {
            error?: string;
            done?: boolean;
            done_reason?: string;
            message?: { content?: string; thinking?: string; tool_calls?: OllamaToolCall[] };
          };
          try {
            evt = JSON.parse(line);
          } catch {
            continue; // ignore partial/garbled lines
          }
          if (evt.error) throw new Error(`Ollama: ${evt.error}`);
          const msg = evt.message;
          if (msg) {
            if (typeof msg.content === 'string' && msg.content.length > 0) {
              content += msg.content;
              params.onText?.(msg.content);
            }
            if (typeof msg.thinking === 'string' && msg.thinking.length > 0) {
              thinking += msg.thinking;
            }
            if (Array.isArray(msg.tool_calls)) {
              for (const tc of msg.tool_calls) {
                const name = tc?.function?.name;
                if (!name) continue;
                let raw: unknown = tc.function.arguments ?? {};
                let argsError: string | undefined;
                if (typeof raw === 'string') {
                  try {
                    raw = JSON.parse(raw);
                  } catch {
                    argsError = 'arguments JSON was incomplete or invalid (the response may have been cut off)';
                    raw = {};
                  }
                }
                toolCalls.push({
                  function: {
                    name,
                    arguments: (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>,
                  },
                  ...(argsError ? { argsError } : {}),
                });
              }
            }
          }
          if (evt.done) doneReason = evt.done_reason || 'stop';
        }
      }
    } catch (e) {
      disarmIdle();
      if (ac.signal.aborted) {
        throw new OllamaTimeoutError(
          `Ollama stopped sending data for ${Math.round(this.idleTimeoutMs / 1000)}s — aborted.`,
        );
      }
      throw e;
    }
    disarmIdle();

    // The same logical tool call can be emitted more than once across chunks
    // by some models/runners; Ollama tool calls have no id, so de-duplicate by
    // name + arguments to avoid executing a tool twice.
    const seen = new Set<string>();
    const deduped = toolCalls.filter((tc) => {
      const key = `${tc.function.name}${JSON.stringify(tc.function.arguments)}${tc.argsError ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    return { content, thinking, toolCalls: deduped, doneReason };
  }
}

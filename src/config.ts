import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Minimal, dependency-free `.env` loader. Reads a `.env` file from the current
 * working directory and copies any keys that are not already set in the
 * environment. Supports `#` comments and single/double quoted values.
 */
function loadDotEnv(): void {
  const file = resolve(process.cwd(), '.env');
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && !(key in process.env)) process.env[key] = value;
  }
}

export interface Config {
  /** Base URL of the local Ollama server, without a trailing slash. */
  ollamaUrl: string;
  /** Local model name (must support tool calling). */
  model: string;
  /** Sampling temperature. */
  temperature: number;
  /** Optional context window override. */
  numCtx?: number;
  /**
   * Abort a streaming request if no data arrives for this many milliseconds.
   * Generous by default so a slow cold model load is not killed, but bounded
   * so a stalled server can never hang the REPL forever.
   */
  idleTimeoutMs: number;
  /** Absolute path the agent operates within. */
  cwd: string;
}

const DEFAULT_URL = 'http://127.0.0.1:11434';
const DEFAULT_MODEL = 'qwen2.5-coder';
const DEFAULT_IDLE_TIMEOUT = 300_000;

function normalizeUrl(raw: string): string {
  const trimmed = raw.replace(/\/+$/, '');
  return /^https?:\/\//.test(trimmed) ? trimmed : `http://${trimmed}`;
}

export function loadConfig(): Config {
  loadDotEnv();
  const url = process.env.CC2_OLLAMA_URL || process.env.OLLAMA_HOST || DEFAULT_URL;
  const temperatureRaw = process.env.CC2_TEMPERATURE;
  const numCtxRaw = process.env.CC2_NUM_CTX;
  const timeoutRaw = process.env.CC2_TIMEOUT_MS;
  return {
    ollamaUrl: normalizeUrl(url),
    model: process.env.CC2_MODEL || DEFAULT_MODEL,
    temperature:
      temperatureRaw && Number.isFinite(Number(temperatureRaw)) ? Number(temperatureRaw) : 0.2,
    numCtx: numCtxRaw && Number.isFinite(Number(numCtxRaw)) ? Number(numCtxRaw) : undefined,
    idleTimeoutMs:
      timeoutRaw && Number.isFinite(Number(timeoutRaw)) ? Number(timeoutRaw) : DEFAULT_IDLE_TIMEOUT,
    cwd: process.cwd(),
  };
}

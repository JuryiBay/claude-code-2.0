import { spawn } from 'node:child_process';
import { TextDecoder } from 'node:util';
import type { Tool, ToolResult } from './types';
import { getString, getNumber } from '../util/args';

const DEFAULT_TIMEOUT = 120_000;
const MAX_OUTPUT = 60_000;
/** Grace period after a timeout kill before we force-resolve regardless. */
const KILL_GRACE_MS = 3_000;

export const runCommandTool: Tool = {
  name: 'run_command',
  description:
    'Run a shell command in the working directory and return its combined output. Uses cmd.exe on Windows and /bin/sh on macOS/Linux, so use commands valid for the current OS. Requires approval.',
  parameters: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The command line to execute.' },
      timeout_ms: {
        type: 'integer',
        description: 'Kill the command after this many milliseconds (default 120000).',
      },
    },
    required: ['command'],
  },
  readOnly: false,
  async run(input, ctx) {
    const command = getString(input, 'command', { required: true })!;
    const timeout = getNumber(input, 'timeout_ms') ?? DEFAULT_TIMEOUT;

    const approved = await ctx.requireApproval({
      tool: 'run_command',
      summary: 'Run a shell command',
      detail: command,
      destructive: true,
    });
    if (!approved) return { content: 'User declined the command.', isError: true };

    return exec(command, ctx.cwd, timeout);
  },
};

/** Terminate a child and any processes it spawned, cross-platform. */
function killTree(pid: number | undefined, isWindows: boolean): void {
  if (pid === undefined) return;
  if (isWindows) {
    try {
      spawn('taskkill', ['/pid', String(pid), '/t', '/f']);
    } catch {
      /* best effort */
    }
    return;
  }
  // POSIX: the child is its own process-group leader (detached), so a negative
  // pid signals the whole group. Escalate to SIGKILL after a short grace.
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    /* group may already be gone */
  }
  setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* already dead */
    }
  }, KILL_GRACE_MS).unref();
}

function exec(command: string, cwd: string, timeout: number): Promise<ToolResult> {
  return new Promise((resolve) => {
    const isWindows = process.platform === 'win32';
    const shell = isWindows ? process.env.ComSpec || 'cmd.exe' : '/bin/sh';
    const shellArgs = isWindows ? ['/d', '/s', '/c', command] : ['-c', command];

    let child;
    try {
      child = spawn(shell, shellArgs, { cwd, detached: !isWindows });
    } catch (e) {
      resolve({ content: `Failed to start command: ${(e as Error).message}`, isError: true });
      return;
    }

    const outDecoder = new TextDecoder();
    const errDecoder = new TextDecoder();
    let output = '';
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const append = (decoder: TextDecoder, data: Buffer): void => {
      if (output.length >= MAX_OUTPUT) {
        truncated = true;
        return; // stop accumulating to avoid unbounded memory growth
      }
      output += decoder.decode(data, { stream: true });
    };

    const finish = (suffix: string, isError: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (hardTimer) clearTimeout(hardTimer);
      output += outDecoder.decode();
      output += errDecoder.decode();
      let body = output.length > MAX_OUTPUT ? output.slice(0, MAX_OUTPUT) : output;
      if (truncated || output.length > MAX_OUTPUT) body += '\n… (output truncated)';
      if (!body.trim()) body = '(no output)';
      resolve({ content: body + suffix, isError });
    };

    let hardTimer: ReturnType<typeof setTimeout> | null = null;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid, isWindows);
      // If 'close' never fires (e.g. a surviving grandchild keeps a pipe open),
      // force-resolve so a turn can never hang indefinitely.
      hardTimer = setTimeout(() => finish(`\n(timed out after ${timeout}ms)`, true), KILL_GRACE_MS + 1_000);
    }, timeout);

    child.stdout?.on('data', (d: Buffer) => append(outDecoder, d));
    child.stderr?.on('data', (d: Buffer) => append(errDecoder, d));
    child.on('error', (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (hardTimer) clearTimeout(hardTimer);
      resolve({ content: `Failed to start command: ${err.message}`, isError: true });
    });
    child.on('close', (code: number | null) => {
      if (timedOut) {
        finish(`\n(timed out after ${timeout}ms)`, true);
        return;
      }
      finish(code === 0 ? '' : `\n(exit code ${code})`, code !== 0);
    });
  });
}

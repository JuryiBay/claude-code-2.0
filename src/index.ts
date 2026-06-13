import { loadConfig, type Config } from './config';
import { OllamaClient } from './api/ollama';
import { createGuard, type ApprovalMode } from './permissions/guard';
import { createSession, runTurn } from './agent/loop';
import { ask, closePrompt } from './ui/prompt';
import * as render from './ui/render';
import * as ansi from './ui/ansi';

/** Verify Ollama is reachable and the configured model is installed. */
async function preflight(client: OllamaClient, config: Config): Promise<boolean> {
  let models: string[];
  try {
    models = await client.listModels();
  } catch (e) {
    render.error(`Cannot reach Ollama at ${config.ollamaUrl}.`);
    render.info('Install Ollama from https://ollama.com, then run "ollama serve".');
    render.info(`Details: ${(e as Error).message}`);
    return false;
  }

  const wanted = config.model;
  const wantedBase = wanted.split(':')[0];
  const installed = models.some((m) => m === wanted || m.split(':')[0] === wantedBase);
  if (!installed) {
    render.error(`Model "${wanted}" is not installed in Ollama.`);
    render.info(`Pull it first:  ollama pull ${wanted}`);
    if (models.length > 0) render.info(`Installed models: ${models.join(', ')}`);
    return false;
  }
  return true;
}

function printHelp(): void {
  render.info(
    [
      'Commands:',
      '  /help     show this help',
      '  /clear    reset the conversation context',
      '  /auto     toggle auto-approve for writes and commands',
      '  /exit     quit (also /quit)',
      '',
      'Type any request to have the agent work on your project.',
      'Flags: --auto (auto-approve), --readonly (block all writes/commands).',
    ].join('\n'),
  );
}

async function main(): Promise<void> {
  const config = loadConfig();
  const args = process.argv.slice(2);
  const mode: ApprovalMode = args.includes('--auto')
    ? 'auto'
    : args.includes('--readonly')
      ? 'readonly'
      : 'ask';

  const client = new OllamaClient(config.ollamaUrl, config.idleTimeoutMs);

  render.banner(config.model, config.cwd, config.ollamaUrl);
  if (!(await preflight(client, config))) {
    closePrompt();
    process.exit(1);
  }
  if (mode === 'auto') render.warn('auto-approve is ON — tools run without asking.');
  if (mode === 'readonly') render.info('read-only mode — writes and commands are blocked.');

  const guard = createGuard(mode);
  const session = createSession();

  // One-shot mode:  cc2 "fix the failing test"
  const oneShot = args.filter((a) => !a.startsWith('--')).join(' ').trim();
  if (oneShot) {
    await runTurn(client, config, guard, session, oneShot);
    render.assistantEnd();
    closePrompt();
    return;
  }

  // Interactive REPL.
  for (;;) {
    const input = (await ask(`\n${ansi.cyan('›')} `)).trim();
    if (!input) continue;
    if (input === '/exit' || input === '/quit') break;
    if (input === '/help') {
      printHelp();
      continue;
    }
    if (input === '/clear') {
      session.messages.length = 0;
      render.info('context cleared.');
      continue;
    }
    if (input === '/auto') {
      guard.mode = guard.mode === 'auto' ? 'ask' : 'auto';
      render.warn(`auto-approve ${guard.mode === 'auto' ? 'ON' : 'OFF'}.`);
      continue;
    }
    await runTurn(client, config, guard, session, input);
  }

  closePrompt();
  render.info('bye.');
}

main().catch((err) => {
  render.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  closePrompt();
  process.exit(1);
});

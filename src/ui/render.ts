import * as ansi from './ansi';

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let spinnerTimer: ReturnType<typeof setInterval> | null = null;

export function banner(model: string, cwd: string, ollamaUrl: string): void {
  const rule = ansi.dim('─'.repeat(52));
  console.log();
  console.log(`${ansi.bold(ansi.magenta('CLAUDE CODE 2.0'))}  ${ansi.dim('· local terminal coding agent')}`);
  console.log(rule);
  console.log(`${ansi.dim('model ')} ${ansi.cyan(model)}`);
  console.log(`${ansi.dim('engine')} ${ansi.gray(ollamaUrl + ' (local Ollama)')}`);
  console.log(`${ansi.dim('cwd   ')} ${cwd}`);
  console.log(`${ansi.dim('help  ')} ${ansi.gray('/help  /clear  /auto  /exit')}`);
  console.log(rule);
}

export function assistantStart(): void {
  process.stdout.write(`\n${ansi.magenta('●')} `);
}

export function assistantText(text: string): void {
  process.stdout.write(text);
}

export function assistantEnd(): void {
  process.stdout.write('\n');
}

export function toolCall(name: string, summary: string): void {
  const label = summary ? ` ${ansi.dim(summary)}` : '';
  console.log(`${ansi.green('▸')} ${ansi.bold(name)}${label}`);
}

export function toolOutput(text: string, isError = false): void {
  const trimmed = text.length > 800 ? text.slice(0, 800) + ' …' : text;
  const colored = isError ? ansi.red(indent(trimmed)) : ansi.gray(indent(trimmed));
  console.log(colored);
}

export function info(message: string): void {
  console.log(ansi.dim(message));
}

export function warn(message: string): void {
  console.log(ansi.yellow(message));
}

export function error(message: string): void {
  console.log(ansi.red(message));
}

export function startSpinner(label = 'thinking'): void {
  if (!process.stderr.isTTY || spinnerTimer) return;
  let i = 0;
  spinnerTimer = setInterval(() => {
    const frame = SPINNER_FRAMES[i = (i + 1) % SPINNER_FRAMES.length]!;
    process.stderr.write(`\r${ansi.magenta(frame)} ${ansi.dim(label)}… `);
  }, 90);
}

export function stopSpinner(): void {
  if (spinnerTimer) {
    clearInterval(spinnerTimer);
    spinnerTimer = null;
    process.stderr.write('\r\x1b[K');
  }
}

function indent(s: string): string {
  return s
    .split('\n')
    .map((l) => '  ' + l)
    .join('\n');
}

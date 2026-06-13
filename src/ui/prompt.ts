import readline from 'node:readline';

let rl: readline.Interface | null = null;

function getRl(): readline.Interface {
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  }
  return rl;
}

/** Ask a free-form question and resolve with the user's line of input. */
export function ask(question: string): Promise<string> {
  return new Promise((resolve) => getRl().question(question, (answer) => resolve(answer)));
}

/** Yes/no confirmation. Defaults to "no" on empty input. */
export async function confirm(question: string): Promise<boolean> {
  const answer = (await ask(`${question} [y/N] `)).trim().toLowerCase();
  return answer === 'y' || answer === 'yes';
}

/** Close the shared readline interface (call once before exiting). */
export function closePrompt(): void {
  if (rl) {
    rl.close();
    rl = null;
  }
}

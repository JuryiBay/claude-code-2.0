import { readFile } from 'node:fs/promises';
import type { Tool } from './types';
import { resolveWithin, displayPath } from '../util/paths';
import { walkFiles, globToRegExp } from '../util/walk';
import { getString, getBoolean } from '../util/args';

const MAX_MATCHES = 200;
const NUL = String.fromCharCode(0);

export const grepTool: Tool = {
  name: 'grep',
  description:
    'Search file contents using a JavaScript regular expression. Returns matching lines formatted as "path:line: text".',
  parameters: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Regular expression to search for.' },
      path: {
        type: 'string',
        description: 'Directory to search, relative to the working directory. Defaults to ".".',
      },
      glob: {
        type: 'string',
        description: 'Only search files whose path matches this glob, e.g. "**/*.ts".',
      },
      ignore_case: { type: 'boolean', description: 'Case-insensitive search.' },
    },
    required: ['pattern'],
  },
  readOnly: true,
  async run(input, ctx) {
    const pattern = getString(input, 'pattern', { required: true })!;
    const path = getString(input, 'path');
    const glob = getString(input, 'glob');
    const ignoreCase = getBoolean(input, 'ignore_case');

    let regex: RegExp;
    try {
      regex = new RegExp(pattern, ignoreCase ? 'i' : '');
    } catch (e) {
      return { content: `Invalid regular expression: ${(e as Error).message}`, isError: true };
    }

    const base = resolveWithin(ctx.cwd, path ?? '.');
    const globRegex = glob ? globToRegExp(glob) : null;
    const files = await walkFiles(base);
    const results: string[] = [];

    for (const file of files) {
      if (results.length >= MAX_MATCHES) break;
      if (globRegex && !globRegex.test(file.rel)) continue;
      let text: string;
      try {
        text = await readFile(file.abs, 'utf8');
      } catch {
        continue;
      }
      if (text.includes(NUL)) continue; // skip binary files
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (regex.test(lines[i]!)) {
          results.push(`${displayPath(ctx.cwd, file.abs)}:${i + 1}: ${lines[i]!.trim()}`);
          if (results.length >= MAX_MATCHES) break;
        }
      }
    }

    if (results.length === 0) return { content: 'No matches found.' };
    let body = results.join('\n');
    if (results.length >= MAX_MATCHES) body += `\n… (stopped at ${MAX_MATCHES} matches)`;
    return { content: body };
  },
};

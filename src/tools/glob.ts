import type { Tool } from './types';
import { resolveWithin, displayPath } from '../util/paths';
import { walkFiles, globToRegExp } from '../util/walk';
import { getString } from '../util/args';

const MAX_RESULTS = 300;

export const globTool: Tool = {
  name: 'glob',
  description:
    'Find files whose path matches a glob pattern (supports * and **). Returns paths relative to the working directory.',
  parameters: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'Glob pattern, e.g. "src/**/*.ts".' },
      path: {
        type: 'string',
        description: 'Base directory to search from. Defaults to ".".',
      },
    },
    required: ['pattern'],
  },
  readOnly: true,
  async run(input, ctx) {
    const pattern = getString(input, 'pattern', { required: true })!;
    const path = getString(input, 'path');
    const base = resolveWithin(ctx.cwd, path ?? '.');
    const regex = globToRegExp(pattern);

    const files = await walkFiles(base);
    const matched = files
      .filter((f) => regex.test(f.rel))
      .map((f) => displayPath(ctx.cwd, f.abs))
      .sort();

    if (matched.length === 0) return { content: 'No files matched.' };
    let body = matched.slice(0, MAX_RESULTS).join('\n');
    if (matched.length > MAX_RESULTS) body += `\n… (${matched.length - MAX_RESULTS} more)`;
    return { content: body };
  },
};

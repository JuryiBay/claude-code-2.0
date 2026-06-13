import { readdir } from 'node:fs/promises';
import type { Tool } from './types';
import { resolveWithin } from '../util/paths';
import { getString } from '../util/args';

export const listDirTool: Tool = {
  name: 'list_dir',
  description:
    'List the immediate entries of a directory (not recursive). Directory names are suffixed with a slash.',
  parameters: {
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Directory to list, relative to the working directory. Defaults to ".".',
      },
    },
    required: [],
  },
  readOnly: true,
  async run(input, ctx) {
    const path = getString(input, 'path') ?? '.';
    const abs = resolveWithin(ctx.cwd, path);
    let entries;
    try {
      entries = await readdir(abs, { withFileTypes: true });
    } catch (e) {
      return { content: `Could not list ${path}: ${(e as Error).message}`, isError: true };
    }
    const lines = entries
      .filter((e) => e.name !== '.git' && e.name !== 'node_modules')
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    return { content: lines.length ? lines.join('\n') : '(empty directory)' };
  },
};

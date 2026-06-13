import { readFile } from 'node:fs/promises';
import type { Tool } from './types';
import { resolveWithin } from '../util/paths';
import { getString, getNumber } from '../util/args';

const MAX_BYTES = 512 * 1024;

export const readFileTool: Tool = {
  name: 'read_file',
  description:
    'Read a text file from the working directory. Returns the content with 1-based line numbers. Use offset and limit to page through large files.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'File path relative to the working directory.' },
      offset: { type: 'integer', description: '1-based line number to start reading from.' },
      limit: { type: 'integer', description: 'Maximum number of lines to read.' },
    },
    required: ['path'],
  },
  readOnly: true,
  async run(input, ctx) {
    const path = getString(input, 'path', { required: true })!;
    const offset = getNumber(input, 'offset');
    const limit = getNumber(input, 'limit');
    const abs = resolveWithin(ctx.cwd, path);

    let buf: Buffer;
    try {
      buf = await readFile(abs);
    } catch (e) {
      return { content: `Could not read ${path}: ${(e as Error).message}`, isError: true };
    }
    if (buf.byteLength > MAX_BYTES) {
      return {
        content: `File is large (${buf.byteLength} bytes). Read a slice with offset/limit.`,
        isError: true,
      };
    }

    const lines = buf.toString('utf8').split('\n');
    const start = Math.max(0, (offset ?? 1) - 1);
    const end = limit ? start + limit : lines.length;
    const slice = lines.slice(start, end);
    if (slice.length === 0) return { content: '(no lines in that range)' };

    const lastNo = start + slice.length;
    const width = String(lastNo).length;
    const body = slice
      .map((l, i) => `${String(start + i + 1).padStart(width, ' ')}  ${l}`)
      .join('\n');
    return { content: body };
  },
};

import { writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Tool } from './types';
import { resolveWithin, displayPath } from '../util/paths';
import { getString } from '../util/args';

export const writeFileTool: Tool = {
  name: 'write_file',
  description:
    'Create a new file or completely overwrite an existing one with the given content. Creates parent directories as needed. Requires approval.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'File path relative to the working directory.' },
      content: { type: 'string', description: 'The full content to write.' },
    },
    required: ['path', 'content'],
  },
  readOnly: false,
  async run(input, ctx) {
    const path = getString(input, 'path', { required: true })!;
    const content = getString(input, 'content', { required: true })!;
    const abs = resolveWithin(ctx.cwd, path);
    const rel = displayPath(ctx.cwd, abs);
    const exists = existsSync(abs);

    const approved = await ctx.requireApproval({
      tool: 'write_file',
      summary: `${exists ? 'Overwrite' : 'Create'} ${rel} (${content.length} chars)`,
      destructive: true,
    });
    if (!approved) return { content: 'User declined the write.', isError: true };

    try {
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, content, 'utf8');
    } catch (e) {
      return { content: `Failed to write ${rel}: ${(e as Error).message}`, isError: true };
    }
    return { content: `${exists ? 'Overwrote' : 'Created'} ${rel}.` };
  },
};

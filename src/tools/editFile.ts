import { readFile, writeFile } from 'node:fs/promises';
import type { Tool } from './types';
import { resolveWithin, displayPath } from '../util/paths';
import { getString } from '../util/args';

export const editFileTool: Tool = {
  name: 'edit_file',
  description:
    'Replace an exact string in a file with new text. The old_string must appear exactly once, otherwise the edit is rejected so you can make it more specific. Requires approval.',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'File path relative to the working directory.' },
      old_string: {
        type: 'string',
        description: 'Exact text to replace. Include enough context to be unique.',
      },
      new_string: { type: 'string', description: 'Replacement text.' },
    },
    required: ['path', 'old_string', 'new_string'],
  },
  readOnly: false,
  async run(input, ctx) {
    const path = getString(input, 'path', { required: true })!;
    const oldStr = getString(input, 'old_string', { required: true })!;
    const newStr = getString(input, 'new_string', { required: true })!;
    if (oldStr === newStr) {
      return { content: 'old_string and new_string are identical; nothing to do.', isError: true };
    }
    const abs = resolveWithin(ctx.cwd, path);
    const rel = displayPath(ctx.cwd, abs);

    let original: string;
    try {
      original = await readFile(abs, 'utf8');
    } catch (e) {
      return { content: `Could not read ${rel}: ${(e as Error).message}`, isError: true };
    }

    const occurrences = original.split(oldStr).length - 1;
    if (occurrences === 0) return { content: 'old_string was not found in the file.', isError: true };
    if (occurrences > 1) {
      return {
        content: `old_string appears ${occurrences} times; add surrounding context to make it unique.`,
        isError: true,
      };
    }

    // Use a function replacer so `$&`, `$1`, etc. in new_string stay literal.
    const updated = original.replace(oldStr, () => newStr);

    const approved = await ctx.requireApproval({
      tool: 'edit_file',
      summary: `Edit ${rel}`,
      detail: miniDiff(oldStr, newStr),
      destructive: true,
    });
    if (!approved) return { content: 'User declined the edit.', isError: true };

    try {
      await writeFile(abs, updated, 'utf8');
    } catch (e) {
      return { content: `Failed to write ${rel}: ${(e as Error).message}`, isError: true };
    }
    return { content: `Edited ${rel}.` };
  },
};

function miniDiff(oldStr: string, newStr: string): string {
  const minus = oldStr.split('\n').map((l) => `- ${l}`).join('\n');
  const plus = newStr.split('\n').map((l) => `+ ${l}`).join('\n');
  return `${minus}\n${plus}`;
}

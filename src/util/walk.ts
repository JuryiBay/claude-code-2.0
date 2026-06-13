import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

/** Directories that are never worth walking for an agent. */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.cache',
  'coverage',
  '.venv',
  '__pycache__',
]);

export interface WalkEntry {
  /** Absolute path. */
  abs: string;
  /** Path relative to the walk root, using forward slashes. */
  rel: string;
}

/**
 * Recursively collect files under `base`, skipping heavy/irrelevant
 * directories and capping the total to keep things responsive.
 */
export async function walkFiles(base: string, max = 5000): Promise<WalkEntry[]> {
  const out: WalkEntry[] = [];

  async function recurse(dir: string): Promise<void> {
    if (out.length >= max) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // unreadable directory — skip silently
    }
    for (const entry of entries) {
      if (out.length >= max) return;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        await recurse(abs);
      } else if (entry.isFile()) {
        out.push({ abs, rel: relative(base, abs).split(/[\\/]/).join('/') });
      }
    }
  }

  await recurse(base);
  return out;
}

/**
 * Translate a glob pattern into an anchored RegExp. Supports:
 *   *   — any run of characters except `/`
 *   **  — any number of path segments (with `**\/` matching zero or more)
 *   ?   — a single character except `/`
 * Match candidate paths that use forward slashes.
 */
export function globToRegExp(glob: string): RegExp {
  const g = glob.replace(/\\/g, '/');
  let re = '^';
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!;
    if (c === '*') {
      if (g[i + 1] === '*') {
        i++;
        if (g[i + 1] === '/') {
          i++;
          re += '(?:[^/]*/)*'; // **/  → zero or more path segments
        } else {
          re += '.*'; // bare ** → anything, including slashes
        }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '/') {
      re += '/';
    } else if ('.+^${}()|[]\\'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  re += '$';
  return new RegExp(re);
}

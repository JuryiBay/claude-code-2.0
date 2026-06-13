import { resolve, relative, isAbsolute, sep, dirname, basename, join } from 'node:path';
import { realpathSync, existsSync } from 'node:fs';

/** True if `target` lies outside `cwd` (lexically). */
function escapes(cwd: string, target: string): boolean {
  const rel = relative(cwd, target);
  if (rel === '') return false;
  return rel === '..' || rel.startsWith(`..${sep}`) || rel.startsWith('../') || isAbsolute(rel);
}

/**
 * Resolve the real (symlink-followed) path. The target may not exist yet
 * (e.g. a file about to be written), so we realpath the deepest existing
 * ancestor and re-append the non-existent tail.
 */
function canonicalize(p: string): string {
  let existing = p;
  const tail: string[] = [];
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) break; // reached the filesystem root
    tail.unshift(basename(existing));
    existing = parent;
  }
  let real: string;
  try {
    real = realpathSync(existing);
  } catch {
    real = existing;
  }
  return tail.length > 0 ? join(real, ...tail) : real;
}

/**
 * Resolve `target` against `cwd` and guarantee the result stays inside `cwd`.
 *
 * Two checks: a fast lexical one, then a symlink-aware canonical one. The
 * canonical check closes the hole where a symlink *inside* the working
 * directory points outside it — a lexical-only check would let read/write
 * escape the sandbox through that link. Works for POSIX symlinks and Windows
 * junctions alike (both are followed by realpath).
 */
export function resolveWithin(cwd: string, target: string): string {
  const abs = isAbsolute(target) ? resolve(target) : resolve(cwd, target);

  // Fast lexical rejection of obvious escapes.
  if (escapes(cwd, abs)) {
    throw new Error(`Path "${target}" escapes the working directory and was blocked.`);
  }

  // Symlink-aware check against the canonical working directory.
  let realCwd: string;
  try {
    realCwd = realpathSync(cwd);
  } catch {
    realCwd = cwd;
  }
  const realAbs = canonicalize(abs);
  if (escapes(realCwd, realAbs)) {
    throw new Error(
      `Path "${target}" resolves outside the working directory (via a symlink) and was blocked.`,
    );
  }

  return abs;
}

/** Render an absolute path as a tidy, working-directory-relative path. */
export function displayPath(cwd: string, abs: string): string {
  const rel = relative(cwd, abs);
  if (rel === '') return '.';
  return rel.split(/[\\/]/).join('/');
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, readFile, symlink, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveWithin } from '../src/util/paths';
import { globToRegExp } from '../src/util/walk';
import { readFileTool } from '../src/tools/readFile';
import { writeFileTool } from '../src/tools/writeFile';
import { editFileTool } from '../src/tools/editFile';
import { grepTool } from '../src/tools/grep';
import { globTool } from '../src/tools/glob';
import { runCommandTool } from '../src/tools/runCommand';
import { runTool } from '../src/tools/registry';
import type { ToolContext } from '../src/tools/types';

async function tmp(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'cc2-'));
}

const ctx = (cwd: string): ToolContext => ({ cwd, requireApproval: async () => true });

test('resolveWithin blocks path traversal', () => {
  assert.throws(() => resolveWithin(join(tmpdir(), 'proj'), '../../etc/passwd'));
});

test('resolveWithin allows paths inside the working directory', async () => {
  const cwd = await realpath(await tmp());
  assert.equal(resolveWithin(cwd, 'a/b.txt'), join(cwd, 'a', 'b.txt'));
});

test('resolveWithin blocks escape through an in-tree symlink', async () => {
  const cwd = await realpath(await tmp());
  const outside = await tmp(); // a sibling temp dir, outside cwd
  await writeFile(join(outside, 'secret.txt'), 'SECRET');
  await mkdir(join(cwd, 'inside'));
  try {
    await symlink(outside, join(cwd, 'inside', 'link'), 'dir');
  } catch {
    return; // symlink not permitted on this host (e.g. unprivileged Windows) — skip
  }
  assert.throws(() => resolveWithin(cwd, 'inside/link/secret.txt'));
});

test('globToRegExp matches root and nested files', () => {
  const re = globToRegExp('**/*.ts');
  assert.ok(re.test('index.ts'));
  assert.ok(re.test('src/a/b.ts'));
  assert.ok(!re.test('index.js'));
});

test('write then read round-trips with line numbers', async () => {
  const cwd = await tmp();
  const w = await writeFileTool.run({ path: 'hello.txt', content: 'hi\nthere' }, ctx(cwd));
  assert.equal(w.isError, undefined);
  const r = await readFileTool.run({ path: 'hello.txt' }, ctx(cwd));
  assert.match(r.content, /1 {2}hi/);
  assert.match(r.content, /2 {2}there/);
});

test('edit replaces a unique string', async () => {
  const cwd = await tmp();
  await writeFile(join(cwd, 'f.txt'), 'foo bar baz');
  const e = await editFileTool.run(
    { path: 'f.txt', old_string: 'bar', new_string: 'QUX' },
    ctx(cwd),
  );
  assert.equal(e.isError, undefined);
  assert.equal(await readFile(join(cwd, 'f.txt'), 'utf8'), 'foo QUX baz');
});

test('edit rejects a non-unique string', async () => {
  const cwd = await tmp();
  await writeFile(join(cwd, 'f.txt'), 'x x');
  const e = await editFileTool.run({ path: 'f.txt', old_string: 'x', new_string: 'y' }, ctx(cwd));
  assert.equal(e.isError, true);
});

test('edit treats $ in the replacement literally', async () => {
  const cwd = await tmp();
  await writeFile(join(cwd, 'f.txt'), 'price: HERE');
  await editFileTool.run(
    { path: 'f.txt', old_string: 'HERE', new_string: '$5 & $& done' },
    ctx(cwd),
  );
  assert.equal(await readFile(join(cwd, 'f.txt'), 'utf8'), 'price: $5 & $& done');
});

test('grep finds matches and reports path:line', async () => {
  const cwd = await tmp();
  await writeFile(join(cwd, 'a.ts'), 'const answer = 42;\n// nope');
  const g = await grepTool.run({ pattern: 'answer', glob: '**/*.ts' }, ctx(cwd));
  assert.match(g.content, /a\.ts:1:/);
});

test('glob lists matching files', async () => {
  const cwd = await tmp();
  await mkdir(join(cwd, 'src'));
  await writeFile(join(cwd, 'src', 'm.ts'), '');
  const g = await globTool.run({ pattern: '**/*.ts' }, ctx(cwd));
  assert.match(g.content, /src\/m\.ts/);
});

test('run_command returns command output', async () => {
  const cwd = await tmp();
  const r = await runCommandTool.run({ command: 'echo hello-cc2' }, ctx(cwd));
  assert.match(r.content, /hello-cc2/);
});

test('runTool turns a missing required argument into an error result', async () => {
  const cwd = await tmp();
  const r = await runTool('read_file', {}, ctx(cwd));
  assert.equal(r.isError, true);
  assert.match(r.content, /path/);
});

test('runTool reports an unknown tool', async () => {
  const cwd = await tmp();
  const r = await runTool('nonexistent', {}, ctx(cwd));
  assert.equal(r.isError, true);
});

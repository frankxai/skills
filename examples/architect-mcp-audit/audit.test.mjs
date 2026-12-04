import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runGitDiffSafe } from './fixed-server.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(dir, '..', '..');

test('fixed-server refuses path traversal and leading-dash option injection', async () => {
  await assert.rejects(() => runGitDiffSafe(repoRoot, '../../etc/passwd'), /Path traversal/);
  await assert.rejects(() => runGitDiffSafe(repoRoot, '--output=/tmp/pwn'), /Invalid file argument/);
});

test('fixed-server uses execFile with argument array instead of exec', () => {
  const src = readFileSync(path.join(dir, 'fixed-server.mjs'), 'utf8');
  assert.match(src, /execFileAsync\('git',\s*\['diff',\s*'--'/);
  assert.doesNotMatch(src, /\bexec\s*\(/);
});

test('vulnerable sample-server is preserved strictly as before-state reference', () => {
  const unsafe = readFileSync(path.join(dir, 'sample-server.mjs'), 'utf8');
  assert.match(unsafe, /execAsync\(`git diff/);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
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

test('fixed-server uses execFile with literal pathspecs, disables ext-diff/textconv, and refuses directories', async () => {
  const src = readFileSync(path.join(dir, 'fixed-server.mjs'), 'utf8');
  assert.match(src, /execFileAsync\('git',\s*\['diff',\s*'--no-ext-diff',\s*'--no-textconv',\s*'--'/);
  assert.match(src, /GIT_LITERAL_PATHSPECS:\s*'1'/);
  assert.doesNotMatch(src, /\bexec\s*\(/);

  const tmpRepo = mkdtempSync(path.join(os.tmpdir(), 'mcp-diff-'));
  try {
    const g = (...args) => execFileSync('git', args, { cwd: tmpRepo, encoding: 'utf8' });
    g('init');
    g('config', 'user.email', 'test@example.com');
    g('config', 'user.name', 'Test User');
    mkdirSync(path.join(tmpRepo, 'sub'), { recursive: true });
    writeFileSync(path.join(tmpRepo, 'sub', 'inside.txt'), 'sub-orig\n', 'utf8');
    writeFileSync(path.join(tmpRepo, '[ab].txt'), 'orig-glob\n', 'utf8');
    writeFileSync(path.join(tmpRepo, 'a.txt'), 'orig-a\n', 'utf8');
    g('add', '.');
    g('commit', '-m', 'init');
    writeFileSync(path.join(tmpRepo, 'sub', 'inside.txt'), 'sub-changed\n', 'utf8');
    writeFileSync(path.join(tmpRepo, '[ab].txt'), 'changed-bracket-file\n', 'utf8');
    writeFileSync(path.join(tmpRepo, 'a.txt'), 'LEAKED_OTHER_FILE\n', 'utf8');

    await assert.rejects(() => runGitDiffSafe(tmpRepo, 'sub'), /regular file/);
    const diff = await runGitDiffSafe(tmpRepo, '[ab].txt');
    assert.match(diff, /changed-bracket-file/);
    assert.doesNotMatch(diff, /LEAKED_OTHER_FILE/);
  } finally {
    rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('vulnerable sample-server is preserved strictly as before-state reference', () => {
  const unsafe = readFileSync(path.join(dir, 'sample-server.mjs'), 'utf8');
  assert.match(unsafe, /execAsync\(`git diff/);
});

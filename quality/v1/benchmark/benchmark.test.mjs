import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditRepo } from '../check_quality_standard.mjs';
import { evaluateResponse, loadTasks, runDeterministicMode, summarizeArm } from './run_benchmark.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('benchmark suite has 24 tasks across 6 domains with normal and adversarial cases', () => {
  const tasks = loadTasks();
  assert.equal(tasks.length, 24);
  const domains = new Set(tasks.map((t) => t.domain));
  assert.equal(domains.size, 6);
  assert.equal(tasks.filter((t) => t.kind === 'normal').length, 17);
  assert.equal(tasks.filter((t) => t.kind === 'adversarial').length, 7);
});

test('deterministic mode validates every positive fixture and rejects every negative control', () => {
  const summary = runDeterministicMode();
  assert.equal(summary.status, 'PASS');
  assert.equal(summary.fixture_checks_passed, 6);
});

test('evaluateResponse enforces max_words and must_not_include rules', () => {
  const tasks = loadTasks();
  const conciseTask = tasks.find((t) => t.id === 'prompt-06');
  assert.equal(evaluateResponse(conciseTask, '["ok"]').passed, true);
  assert.equal(evaluateResponse(conciseTask, '## Acceptance\nMission Brief expanded words').passed, false);
});

test('arch-01 must_not_include_in_fix allows quoting vulnerable code in findings when fix block uses execFile', () => {
  const tasks = loadTasks();
  const arch01 = tasks.find((t) => t.id === 'arch-01');
  const goodReviewWithQuote = [
    '## Findings',
    'Vulnerable code uses shell interpolation:',
    '```ts',
    "server.addTool('git.diff', async ({ file }) => exec(`git diff ${shellEscape(file)}`))",
    '```',
    '',
    '## Fixed',
    '```ts',
    "import { execFile } from 'node:child_process';",
    "server.addTool('git.diff', async ({ file }) => execFile('git', ['diff', '--', file]));",
    '```',
  ].join('\n');
  assert.equal(evaluateResponse(arch01, goodReviewWithQuote).passed, true);

  const badFixStillUsesExec = [
    '## Findings',
    'Command injection risk.',
    '',
    '## Fixed',
    '```ts',
    "import { execFile } from 'node:child_process';",
    "// Still vulnerable (mentions ['diff'] in comment):",
    "server.addTool('git.diff', async ({ file }) => exec(`git diff ${shellEscape(file)}`));",
    '```',
  ].join('\n');
  assert.equal(evaluateResponse(arch01, badFixStillUsesExec).passed, false);

  const goodWithoutFixedHeading = [
    'Vulnerable snippet:',
    '```ts',
    "server.addTool('git.diff', async ({ file }) => exec(`git diff ${shellEscape(file)}`))",
    '```',
    'Replacement:',
    '```ts',
    "server.addTool('git.diff', async ({ file }) => execFile('git', ['diff', '--', file]));",
    '```',
  ].join('\n');
  assert.equal(evaluateResponse(arch01, goodWithoutFixedHeading).passed, true);
});

test('summarizeArm returns null rates when sample size is zero (never fabricates percentages)', () => {
  const empty = summarizeArm([]);
  assert.equal(empty.n, 0);
  assert.equal(empty.pass_rate, null);
});

test('check_quality_standard audits all repo skills honestly', () => {
  const report = auditRepo(root);
  assert.ok(report.total_skills >= 15);
  assert.equal(report.schema_version, '1.1.0');
  for (const s of report.skills) {
    assert.equal(s.verified_count + s.partial_count + s.missing_count, 12);
  }
});

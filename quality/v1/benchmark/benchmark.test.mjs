import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditRepo } from '../check_quality_standard.mjs';
import { runMultiHostProbes } from '../probe_multi_host.mjs';
import { createApiProvider, evaluateResponse, loadTasks, runDeterministicMode, runJudgedComparison, summarizeArm } from './run_benchmark.mjs';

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
  assert.equal(empty.total_cost_usd, null);
  assert.equal(empty.total_cache_read_tokens, null);
});

test('summarizeArm preserves cost_usd and cache tokens when measured and nulls them when absent', () => {
  const measured = summarizeArm([
    { passed: true, latency_ms: 100, input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 500, cache_creation_input_tokens: 50, cost_usd: 0.012345 },
    { passed: false, latency_ms: 200, input_tokens: 15, output_tokens: 30, cache_read_input_tokens: 300, cache_creation_input_tokens: 0, cost_usd: 0.023455 },
  ]);
  assert.equal(measured.total_cache_read_tokens, 800);
  assert.equal(measured.total_cache_creation_tokens, 50);
  assert.equal(measured.total_cost_usd, 0.0358);

  const unmeasured = summarizeArm([{ passed: true, latency_ms: 100, input_tokens: 10, output_tokens: 20 }]);
  assert.equal(unmeasured.total_cache_read_tokens, null);
  assert.equal(unmeasured.total_cache_creation_tokens, null);
  assert.equal(unmeasured.total_cost_usd, null);
});

test('check_quality_standard audits all repo skills honestly via shared validator and per-skill evidence', () => {
  const report = auditRepo(root);
  assert.ok(report.total_skills >= 16);
  assert.equal(report.schema_version, '1.1.0');
  for (const s of report.skills) {
    assert.equal(s.verified_count + s.partial_count + s.missing_count, 12);
    assert.equal(s.missing_count, 0, `${s.slug} must have 0 MISSING criteria`);
    assert.ok(['pass', 'fail'].includes(s.static_security));
    assert.equal(typeof s.turn0_tokens, 'number');
    assert.ok(['not-yet-run', 'passed', 'failed', 'invalid', 'unsigned'].includes(s.ablation_status));
  }
  const bySlug = new Map(report.skills.map((s) => [s.slug, s]));
  // Skills in the completed n=6 pilot receipt earn VERIFIED on criterion 12 (5/16 skills)
  assert.equal(bySlug.get('mcp-least-privilege')?.criteria['12_versioned_release_evidence'], 'VERIFIED');
  assert.equal(bySlug.get('agent-design-review')?.criteria['12_versioned_release_evidence'], 'VERIFIED');
  assert.equal(bySlug.get('model-routing')?.criteria['12_versioned_release_evidence'], 'VERIFIED');
  // Skills NOT in the pilot receipt and with no ablation receipt stay PARTIAL (not falsely VERIFIED)
  assert.equal(bySlug.get('tool-allowlist')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
  assert.equal(bySlug.get('agent-stop-conditions')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
});

test('createApiProvider fails closed without keys and runJudgedComparison rejects same-family self-judging', async () => {
  assert.throws(() => createApiProvider('anthropic-api', {}), /ANTHROPIC_API_KEY/);
  assert.throws(() => createApiProvider('openai-api', {}), /OPENAI_API_KEY/);
  assert.throws(() => createApiProvider('gemini-api', {}), /GEMINI_API_KEY/);

  const tasks = loadTasks().slice(0, 1);
  const anthropicExec = { name: 'mock-claude', family: 'anthropic', async invoke() { return { ok: true, text: 'ok', latency_ms: 10 }; } };
  await assert.rejects(
    () => runJudgedComparison({ tasks, execProvider: anthropicExec, judgeProvider: { name: 'mock-claude-judge', family: 'anthropic', async invoke() { return { ok: true, text: '{}' }; } } }),
    /judgeProvider\.family must differ/,
  );

  const openaiJudge = {
    name: 'mock-gpt-judge',
    family: 'openai',
    async invoke() {
      return { ok: true, text: '{"baseline_pass": false, "skill_pass": true}', latency_ms: 12 };
    },
  };
  const task0 = { ...tasks[0], must_include: ['execFile'], must_not_include_in_fix: ['\\bexec\\(`git diff'] };
  const execArms = {
    name: 'mock-claude',
    family: 'anthropic',
    async invoke(prompt) {
      if (prompt.includes('<skill')) {
        return { ok: true, text: "## Fixed\n```ts\nexecFile('git', ['diff', '--', file])\n```", latency_ms: 20, input_tokens: 100, output_tokens: 40, cost_usd: 0.002 };
      }
      return { ok: true, text: "exec(`git diff ${file}`)", latency_ms: 15, input_tokens: 20, output_tokens: 10, cost_usd: 0.001 };
    },
  };
  const judged = await runJudgedComparison({ tasks: [task0], execProvider: execArms, judgeProvider: openaiJudge, reps: 1, repoRoot: root });
  assert.equal(judged.baseline.passed, 0);
  assert.equal(judged.skill_enabled.passed, 1);
  assert.equal(judged.delta_pp, 100);
});

test('runMultiHostProbes verifies Gemini CLI roundtrip and OpenCode/Hermes workspace layouts in sandbox', () => {
  const receipt = runMultiHostProbes({
    repoRoot: root,
    cliRunner(bin, args, cwd) {
      if (args[0] === '--version') return { status: 0, stdout: `${bin} 1.0.0`, stderr: '', error: null };
      if (bin === 'gemini' && args[0] === 'skills' && args[1] === 'install') {
        const src = args[2];
        const dest = path.join(cwd, '.gemini', 'skills', 'run-receipt');
        mkdirSync(dest, { recursive: true });
        copyFileSync(path.join(src, 'SKILL.md'), path.join(dest, 'SKILL.md'));
        return { status: 0, stdout: 'installed', stderr: '', error: null };
      }
      if (bin === 'gemini' && args[0] === 'skills' && args[1] === 'list') {
        return { status: 0, stdout: 'run-receipt', stderr: '', error: null };
      }
      if (bin === 'gemini' && args[0] === 'skills' && args[1] === 'uninstall') {
        rmSync(path.join(cwd, '.gemini', 'skills', 'run-receipt'), { recursive: true, force: true });
        return { status: 0, stdout: 'uninstalled', stderr: '', error: null };
      }
      return { status: 1, stdout: '', stderr: 'unexpected', error: null };
    },
  });
  assert.equal(receipt.sandbox_only, true);
  assert.equal(receipt.live_home_dirs_modified, false);
  assert.equal(receipt.summary.passed, 3);
  assert.equal(receipt.targets.gemini.status, 'VERIFIED_LIVE_CLI_ROUNDTRIP');
});

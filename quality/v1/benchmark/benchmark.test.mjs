import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditRepo, collectBenchmarkedSkills } from '../check_quality_standard.mjs';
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
  // Pilot receipt predates HEAD and lacks release_card/test_counts/full-suite COMPLETED status -> PARTIAL, never VERIFIED
  assert.equal(bySlug.get('mcp-least-privilege')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
  assert.equal(bySlug.get('agent-design-review')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
  assert.equal(bySlug.get('model-routing')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
  assert.equal(bySlug.get('tool-allowlist')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
  assert.equal(bySlug.get('agent-stop-conditions')?.criteria['12_versioned_release_evidence'], 'PARTIAL');
});

test('collectBenchmarkedSkills requires pinned HEAD SHA, clean provenance digests, COMPLETED status, release card, clean test counts, full task IDs, and passing skill rows', () => {
  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'bench-gate-'));
  try {
    const benchDir = path.join(tmpRoot, 'quality', 'v1', 'benchmark');
    mkdirSync(benchDir, { recursive: true });
    mkdirSync(path.join(tmpRoot, 'skills', 'tools', 'verified-skill'), { recursive: true });
    mkdirSync(path.join(tmpRoot, 'skills', 'tools', 'failing-skill'), { recursive: true });
    mkdirSync(path.join(tmpRoot, 'skills', 'tools', 'stale-skill'), { recursive: true });
    const verifiedMd = '# Verified\n';
    const failingMd = '# Failing\n';
    writeFileSync(path.join(tmpRoot, 'skills', 'tools', 'verified-skill', 'SKILL.md'), verifiedMd, 'utf8');
    writeFileSync(path.join(tmpRoot, 'skills', 'tools', 'failing-skill', 'SKILL.md'), failingMd, 'utf8');
    writeFileSync(path.join(tmpRoot, 'skills', 'tools', 'stale-skill', 'SKILL.md'), '# Stale\n', 'utf8');
    const headSha = '1'.repeat(40);
    const otherSha = '2'.repeat(40);

    const tasksRaw = `${JSON.stringify({ id: 't-1', target_skill: 'verified-skill' })}\n${JSON.stringify({ id: 't-2', target_skill: 'failing-skill' })}\n`;
    writeFileSync(path.join(benchDir, 'tasks.v1.jsonl'), tasksRaw, 'utf8');
    const sha256 = (t) => createHash('sha256').update(t, 'utf8').digest('hex');
    const tasksDigest = sha256(tasksRaw);
    const skillDigests = {
      'verified-skill': sha256(verifiedMd),
      'failing-skill': sha256(failingMd),
    };

    const writeBenchReceipt = (name, doc) =>
      writeFileSync(path.join(benchDir, name), JSON.stringify(doc, null, 2), 'utf8');

    writeBenchReceipt('stale-receipt.json', {
      status: 'COMPLETED',
      commit_sha: otherSha,
      dirty_worktree: false,
      tasks_digest: tasksDigest,
      skill_digests: skillDigests,
      release_card: 'v1.0.0',
      test_counts: { passed: 10, failed: 0 },
      total_benchmark_tasks: 2,
      repetitions: 1,
      results: [
        { task_id: 't-1', rep: 1, target_skill: 'stale-skill', baseline: { ok: true, passed: false, failures: ['x'] }, skill: { ok: true, passed: true, failures: [] } },
        { task_id: 't-2', rep: 1, target_skill: 'stale-skill', baseline: { ok: true, passed: false, failures: ['x'] }, skill: { ok: true, passed: true, failures: [] } },
      ],
    });

    const staleCtx = collectBenchmarkedSkills(tmpRoot, headSha);
    assert.equal(staleCtx.hasRepoBenchmarkReceipt, true);
    assert.equal(staleCtx.benchmarkedSkills.has('stale-skill'), false);

    // Fails closed when HEAD SHA lookup fails ('untracked')
    const untrackedCtx = collectBenchmarkedSkills(tmpRoot, 'untracked');
    assert.equal(untrackedCtx.benchmarkedSkills.size, 0);

    // Fails closed when task IDs from tasks.v1.jsonl are missing even if row count matches
    writeBenchReceipt('missing-id-receipt.json', {
      status: 'COMPLETED',
      commit_sha: headSha,
      dirty_worktree: false,
      tasks_digest: tasksDigest,
      skill_digests: skillDigests,
      release_card: 'v1.0.0',
      test_counts: { passed: 36, failed: 0 },
      total_benchmark_tasks: 2,
      repetitions: 1,
      results: [
        { task_id: 't-1', rep: 1, target_skill: 'verified-skill', baseline: { ok: true, passed: false, failures: ['x'] }, skill: { ok: true, passed: true, failures: [] } },
        { task_id: 't-1', rep: 1, target_skill: 'verified-skill', baseline: { ok: true, passed: false, failures: ['x'] }, skill: { ok: true, passed: true, failures: [] } },
      ],
    });
    assert.equal(collectBenchmarkedSkills(tmpRoot, headSha).benchmarkedSkills.has('verified-skill'), false);

    writeBenchReceipt('full-receipt.json', {
      status: 'COMPLETED',
      commit_sha: headSha,
      dirty_worktree: false,
      tasks_digest: tasksDigest,
      skill_digests: skillDigests,
      release_card: 'v1.0.0',
      test_counts: { passed: 36, failed: 0 },
      total_benchmark_tasks: 2,
      repetitions: 1,
      incomplete_runs: 0,
      exec_provider: 'anthropic-api',
      exec_family: 'anthropic',
      judge_provider: 'openai-api',
      judge_family: 'openai',
      results: [
        {
          task_id: 't-1',
          rep: 1,
          target_skill: 'verified-skill',
          baseline: { ok: true, passed: false, deterministic_passed: false, judge_passed: false, failures: ['missing execFile'] },
          skill: { ok: true, passed: true, deterministic_passed: true, judge_passed: true, failures: [] },
        },
        {
          task_id: 't-2',
          rep: 1,
          target_skill: 'failing-skill',
          baseline: { ok: true, passed: false, deterministic_passed: false, judge_passed: false, failures: ['missing check'] },
          skill: { ok: true, passed: false, deterministic_passed: false, judge_passed: false, failures: ['missing check'] },
        },
      ],
    });

    // Ensure dropped-failures / malformed-arm / incomplete-row / missing-repetition / omitted-incomplete_runs / ungraded / dirty-worktree receipts do not credit any skill
    const isolatedDropRoot = mkdtempSync(path.join(os.tmpdir(), 'bench-drop-'));
    try {
      mkdirSync(path.join(isolatedDropRoot, 'quality', 'v1', 'benchmark'), { recursive: true });
      mkdirSync(path.join(isolatedDropRoot, 'skills', 'tools', 'verified-skill'), { recursive: true });
      mkdirSync(path.join(isolatedDropRoot, 'skills', 'tools', 'failing-skill'), { recursive: true });
      writeFileSync(path.join(isolatedDropRoot, 'skills', 'tools', 'verified-skill', 'SKILL.md'), verifiedMd, 'utf8');
      writeFileSync(path.join(isolatedDropRoot, 'skills', 'tools', 'failing-skill', 'SKILL.md'), failingMd, 'utf8');
      writeFileSync(
        path.join(isolatedDropRoot, 'quality', 'v1', 'benchmark', 'tasks.v1.jsonl'),
        tasksRaw,
        'utf8',
      );
      const baseMeta = {
        status: 'COMPLETED',
        commit_sha: headSha,
        dirty_worktree: false,
        tasks_digest: tasksDigest,
        skill_digests: skillDigests,
        release_card: 'v1.0.0',
        test_counts: { passed: 36, failed: 0 },
        total_benchmark_tasks: 2,
        repetitions: 1,
        incomplete_runs: 0,
        exec_provider: 'anthropic-api',
        exec_family: 'anthropic',
        judge_provider: 'openai-api',
        judge_family: 'openai',
      };
      const okRows = [
        {
          task_id: 't-1',
          rep: 1,
          target_skill: 'verified-skill',
          baseline: { ok: true, passed: false, deterministic_passed: false, judge_passed: false, failures: ['x'] },
          skill: { ok: true, passed: true, deterministic_passed: true, judge_passed: true, failures: [] },
        },
        {
          task_id: 't-2',
          rep: 1,
          target_skill: 'failing-skill',
          baseline: { ok: true, passed: false, deterministic_passed: false, judge_passed: false, failures: ['x'] },
          skill: { ok: true, passed: true, deterministic_passed: true, judge_passed: true, failures: [] },
        },
      ];
      const dropReceiptFile = path.join(isolatedDropRoot, 'quality', 'v1', 'benchmark', 'drop-receipt.json');
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({
          ...baseMeta,
          results: [
            { ...okRows[0], baseline: { ok: true, passed: false, deterministic_passed: false, judge_passed: false } },
            okRows[1],
          ],
        }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({
          ...baseMeta,
          results: [
            { ...okRows[0], baseline: { ok: true, deterministic_passed: false, judge_passed: false, failures: [null] } },
            okRows[1],
          ],
        }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({
          ...baseMeta,
          results: [
            okRows[0],
            { ...okRows[1], skill: { ok: false, passed: false, deterministic_passed: false, judge_passed: false, failures: ['timeout'] } },
          ],
        }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // Declares 2 repetitions but drops failing rep 2 for t-1 -> rejected
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({
          ...baseMeta,
          repetitions: 2,
          results: [
            okRows[0],
            okRows[1],
            { ...okRows[1], rep: 2 },
          ],
        }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // Omitting incomplete_runs entirely fails closed
      const withoutIncomplete = { ...baseMeta, results: okRows };
      delete withoutIncomplete.incomplete_runs;
      writeFileSync(dropReceiptFile, JSON.stringify(withoutIncomplete), 'utf8');
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // Missing both independent judge and human calibration fails closed
      const withoutGrading = { ...baseMeta, results: okRows };
      delete withoutGrading.judge_provider;
      delete withoutGrading.judge_family;
      writeFileSync(dropReceiptFile, JSON.stringify(withoutGrading), 'utf8');
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // Omitting exec_family / judge_family fails closed even when provider names differ
      const withoutFamilies = { ...baseMeta, results: okRows };
      delete withoutFamilies.exec_family;
      delete withoutFamilies.judge_family;
      writeFileSync(dropReceiptFile, JSON.stringify(withoutFamilies), 'utf8');
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // passed: true while judge_passed: false fails closed
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({
          ...baseMeta,
          results: [
            { ...okRows[0], skill: { ok: true, passed: true, deterministic_passed: true, judge_passed: false, failures: [] } },
            okRows[1],
          ],
        }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // passed: true with non-empty, omitted, or non-array failures fails closed
      for (const badFailures of [['unexpected error'], undefined, 'unexpected']) {
        const badSkillArm = { ok: true, passed: true, deterministic_passed: true, judge_passed: true };
        if (badFailures !== undefined) badSkillArm.failures = badFailures;
        writeFileSync(
          dropReceiptFile,
          JSON.stringify({
            ...baseMeta,
            results: [{ ...okRows[0], skill: badSkillArm }, okRows[1]],
          }),
          'utf8',
        );
        assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      }
      // dirty_worktree: true or mismatched skill_digests fails closed
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({ ...baseMeta, dirty_worktree: true, results: okRows }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({ ...baseMeta, skill_digests: { ...skillDigests, 'verified-skill': '0'.repeat(64) }, results: okRows }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // Same-family judge fails closed
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({ ...baseMeta, judge_provider: 'claude-opus', judge_family: 'anthropic', results: okRows }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.size, 0);
      // Documented human calibration satisfies independent grading gate
      writeFileSync(
        dropReceiptFile,
        JSON.stringify({
          ...withoutGrading,
          human_calibration: { reviewer: 'frank', calibrated_at: '2026-12-05T00:00:00Z' },
        }),
        'utf8',
      );
      assert.equal(collectBenchmarkedSkills(isolatedDropRoot, headSha).benchmarkedSkills.has('verified-skill'), true);
    } finally {
      rmSync(isolatedDropRoot, { recursive: true, force: true });
    }

    // Rejects receipt if a task ID credits the wrong target_skill
    writeBenchReceipt('misattributed-receipt.json', {
      status: 'COMPLETED',
      commit_sha: headSha,
      release_card: 'v1.0.0',
      test_counts: { passed: 36, failed: 0 },
      total_benchmark_tasks: 2,
      repetitions: 1,
      results: [
        { task_id: 't-1', rep: 1, target_skill: 'spoofed-skill', baseline: { ok: true, passed: false, failures: ['x'] }, skill: { ok: true, passed: true, failures: [] } },
        { task_id: 't-2', rep: 1, target_skill: 'failing-skill', baseline: { ok: true, passed: false, failures: ['y'] }, skill: { ok: true, passed: true, failures: [] } },
      ],
    });

    const pinnedCtx = collectBenchmarkedSkills(tmpRoot, headSha);
    assert.equal(pinnedCtx.benchmarkedSkills.has('verified-skill'), true);
    assert.equal(pinnedCtx.benchmarkedSkills.has('failing-skill'), false);
    assert.equal(pinnedCtx.benchmarkedSkills.has('spoofed-skill'), false);

    // Fails closed if tasks.v1.jsonl contains interior blank line or BOM
    writeFileSync(
      path.join(benchDir, 'tasks.v1.jsonl'),
      `${JSON.stringify({ id: 't-1', target_skill: 'verified-skill' })}\n\n${JSON.stringify({ id: 't-2', target_skill: 'failing-skill' })}\n`,
      'utf8',
    );
    assert.equal(collectBenchmarkedSkills(tmpRoot, headSha).benchmarkedSkills.size, 0);
    writeFileSync(
      path.join(benchDir, 'tasks.v1.jsonl'),
      `\uFEFF${JSON.stringify({ id: 't-1', target_skill: 'verified-skill' })}\n${JSON.stringify({ id: 't-2', target_skill: 'failing-skill' })}\n`,
      'utf8',
    );
    assert.equal(collectBenchmarkedSkills(tmpRoot, headSha).benchmarkedSkills.size, 0);

    // Fails closed if tasks.v1.jsonl manifest is missing
    rmSync(path.join(benchDir, 'tasks.v1.jsonl'));
    assert.equal(collectBenchmarkedSkills(tmpRoot, headSha).benchmarkedSkills.size, 0);
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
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

  const stringBoolJudge = {
    name: 'mock-gpt-malformed-judge',
    family: 'openai',
    async invoke() {
      return { ok: true, text: '{"baseline_pass": "false", "skill_pass": "true"}', latency_ms: 8 };
    },
  };
  const malformed = await runJudgedComparison({ tasks: [task0], execProvider: execArms, judgeProvider: stringBoolJudge, reps: 1, repoRoot: root });
  assert.equal(malformed.status, 'INCOMPLETE');
  assert.equal(malformed.incomplete_runs, 1);
  assert.equal(malformed.delta_pp, null);
  assert.equal(malformed.baseline.n, 0);
  assert.equal(malformed.skill_enabled.n, 0);
  assert.equal(malformed.results[0].baseline.ok, false);
  assert.equal(malformed.results[0].baseline.judge_passed, null);
  assert.equal(malformed.results[0].skill.ok, false);
  assert.equal(malformed.results[0].skill.judge_passed, null);

  const failingBaselineExec = {
    name: 'mock-claude-failing-base',
    family: 'anthropic',
    async invoke(prompt) {
      if (prompt.includes('<skill')) {
        return { ok: true, text: "## Fixed\n```ts\nexecFile('git', ['diff', '--', file])\n```", latency_ms: 20 };
      }
      return { ok: false, error: 'timeout', text: '', latency_ms: 5000 };
    },
  };
  const partialExec = await runJudgedComparison({ tasks: [task0], execProvider: failingBaselineExec, judgeProvider: openaiJudge, reps: 1, repoRoot: root });
  assert.equal(partialExec.status, 'INCOMPLETE');
  assert.equal(partialExec.incomplete_runs, 1);
  assert.equal(partialExec.delta_pp, null);
  assert.equal(partialExec.baseline.n, 0);
  assert.equal(partialExec.skill_enabled.n, 0);
  assert.equal(partialExec.results[0].baseline.ok, false);

  // Also verify completed output shape can feed directly into collectBenchmarkedSkills when release metadata is supplied
  const headSha = '3'.repeat(40);
  const gateTmp = mkdtempSync(path.join(os.tmpdir(), 'judged-gate-'));
  try {
    const benchDir = path.join(gateTmp, 'quality', 'v1', 'benchmark');
    const skillDir = path.join(gateTmp, 'skills', 'mcp', task0.target_skill);
    mkdirSync(benchDir, { recursive: true });
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(benchDir, 'tasks.v1.jsonl'), `${JSON.stringify(task0)}\n`, 'utf8');
    copyFileSync(path.join(root, 'skills', 'mcp', task0.target_skill, 'SKILL.md'), path.join(skillDir, 'SKILL.md'));
    const fullRun = await runJudgedComparison({
      tasks: [task0],
      execProvider: execArms,
      judgeProvider: openaiJudge,
      reps: 1,
      repoRoot: gateTmp,
      commitSha: headSha,
      releaseCard: 'v1.0.0',
      testCounts: { passed: 10, failed: 0 },
    });
    assert.equal(fullRun.status, 'COMPLETED');
    assert.equal(fullRun.dirty_worktree, false);
    assert.equal(fullRun.commit_sha, headSha);
    assert.equal(fullRun.results[0].task_id, task0.id);
    assert.equal(fullRun.results[0].target_skill, task0.target_skill);
    writeFileSync(path.join(benchDir, 'judged-receipt.json'), JSON.stringify(fullRun), 'utf8');
    const ctx = collectBenchmarkedSkills(gateTmp, headSha);
    assert.equal(ctx.benchmarkedSkills.has(task0.target_skill), true);
  } finally {
    rmSync(gateTmp, { recursive: true, force: true });
  }

  // Real git repo provenance test: committed inputs pass, dirty working-tree modifications fail closed
  const gitTmp = mkdtempSync(path.join(os.tmpdir(), 'judged-git-'));
  try {
    const benchDir = path.join(gitTmp, 'quality', 'v1', 'benchmark');
    const skillDir = path.join(gitTmp, 'skills', 'mcp', task0.target_skill);
    mkdirSync(benchDir, { recursive: true });
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(benchDir, 'tasks.v1.jsonl'), `${JSON.stringify(task0)}\n`, 'utf8');
    copyFileSync(path.join(root, 'skills', 'mcp', task0.target_skill, 'SKILL.md'), path.join(skillDir, 'SKILL.md'));
    const gitRun = (...args) => execFileSync('git', args, { cwd: gitTmp, encoding: 'utf8' }).trim();
    gitRun('init');
    gitRun('config', 'user.email', 'test@example.com');
    gitRun('config', 'user.name', 'Test User');
    gitRun('add', '.');
    gitRun('commit', '-m', 'init');
    const committedHead = gitRun('rev-parse', 'HEAD');

    const cleanGitRun = await runJudgedComparison({
      execProvider: execArms,
      judgeProvider: openaiJudge,
      reps: 1,
      repoRoot: gitTmp,
      releaseCard: 'v1.0.0',
      testCounts: { passed: 10, failed: 0 },
    });
    assert.equal(cleanGitRun.status, 'COMPLETED');
    assert.equal(cleanGitRun.commit_sha, committedHead);
    assert.equal(cleanGitRun.dirty_worktree, false);
    assert.equal(typeof cleanGitRun.tasks_digest, 'string');
    writeFileSync(path.join(benchDir, 'judged-receipt.json'), JSON.stringify(cleanGitRun), 'utf8');
    assert.equal(collectBenchmarkedSkills(gitTmp, committedHead).benchmarkedSkills.has(task0.target_skill), true);

    // Calling collectBenchmarkedSkills with a second real commit SHA pinned in a receipt fails closed when checkout HEAD is still committedHead
    gitRun('checkout', '-b', 'second-rev');
    writeFileSync(path.join(skillDir, 'SKILL.md'), '# Second Revision Skill\n', 'utf8');
    gitRun('add', '.');
    gitRun('commit', '-m', 'second commit');
    const secondSha = gitRun('rev-parse', 'HEAD');
    const secondShaRun = await runJudgedComparison({
      execProvider: execArms,
      judgeProvider: openaiJudge,
      reps: 1,
      repoRoot: gitTmp,
      releaseCard: 'v1.0.0',
      testCounts: { passed: 10, failed: 0 },
    });
    writeFileSync(path.join(benchDir, 'second-sha-receipt.json'), JSON.stringify(secondShaRun), 'utf8');
    assert.equal(collectBenchmarkedSkills(gitTmp, secondSha).benchmarkedSkills.has(task0.target_skill), true);
    gitRun('checkout', '-');
    assert.equal(collectBenchmarkedSkills(gitTmp, secondSha).benchmarkedSkills.size, 0);
    rmSync(path.join(benchDir, 'second-sha-receipt.json'));

    // Mismatched explicit commitSha fails closed in runner
    await assert.rejects(
      () => runJudgedComparison({ execProvider: execArms, judgeProvider: openaiJudge, reps: 1, repoRoot: gitTmp, commitSha: '4'.repeat(40) }),
      /does not match repo HEAD/,
    );

    // Working-tree modification to SKILL.md alone (without touching the valid receipt on disk!) blocks release credit AND fails runner cleanliness
    writeFileSync(path.join(skillDir, 'SKILL.md'), '# Uncommitted Local Edit\n', 'utf8');
    assert.equal(collectBenchmarkedSkills(gitTmp, committedHead).benchmarkedSkills.size, 0);
    const dirtySkillRun = await runJudgedComparison({
      execProvider: execArms,
      judgeProvider: openaiJudge,
      reps: 1,
      repoRoot: gitTmp,
      commitSha: committedHead,
      releaseCard: 'v1.0.0',
      testCounts: { passed: 10, failed: 0 },
    });
    assert.equal(dirtySkillRun.dirty_worktree, true);
    assert.equal(dirtySkillRun.status, 'INCOMPLETE');
    assert.equal(dirtySkillRun.skill_digests[task0.target_skill], cleanGitRun.skill_digests[task0.target_skill]);
    const forgedReceipt = { ...dirtySkillRun, status: 'COMPLETED', dirty_worktree: false, skill_digests: { [task0.target_skill]: 'f'.repeat(64) } };
    writeFileSync(path.join(benchDir, 'judged-receipt.json'), JSON.stringify(forgedReceipt), 'utf8');
    assert.equal(collectBenchmarkedSkills(gitTmp, committedHead).benchmarkedSkills.size, 0);

    // Reset SKILL.md and modify working-tree tasks.v1.jsonl: gate still pins to committed git manifest
    gitRun('checkout', '--', 'skills');
    const altTask = { ...task0, id: 'modified-working-tree-id' };
    writeFileSync(path.join(benchDir, 'tasks.v1.jsonl'), `${JSON.stringify(altTask)}\n`, 'utf8');
    const dirtyTaskRun = await runJudgedComparison({
      execProvider: execArms,
      judgeProvider: openaiJudge,
      reps: 1,
      repoRoot: gitTmp,
      releaseCard: 'v1.0.0',
      testCounts: { passed: 10, failed: 0 },
    });
    assert.equal(dirtyTaskRun.dirty_worktree, true);
    assert.equal(dirtyTaskRun.status, 'INCOMPLETE');
    assert.equal(dirtyTaskRun.tasks_digest, cleanGitRun.tasks_digest);
  } finally {
    rmSync(gitTmp, { recursive: true, force: true });
  }

  const throwingProvider = {
    name: 'mock-throwing-judge',
    family: 'openai',
    async invoke() {
      throw new Error('network reset');
    },
  };
  const rejectedCall = await runJudgedComparison({ tasks: [task0], execProvider: execArms, judgeProvider: throwingProvider, reps: 1, repoRoot: root });
  assert.equal(rejectedCall.status, 'INCOMPLETE');
  assert.equal(rejectedCall.incomplete_runs, 1);
  assert.equal(rejectedCall.delta_pp, null);

  const emptyTextExec = {
    name: 'mock-claude-empty-text',
    family: 'anthropic',
    async invoke() {
      return { ok: true, text: '   ', latency_ms: 5 };
    },
  };
  const emptyTextCall = await runJudgedComparison({ tasks: [task0], execProvider: emptyTextExec, judgeProvider: openaiJudge, reps: 1, repoRoot: root });
  assert.equal(emptyTextCall.status, 'INCOMPLETE');
  assert.equal(emptyTextCall.incomplete_runs, 1);
  assert.equal(emptyTextCall.delta_pp, null);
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

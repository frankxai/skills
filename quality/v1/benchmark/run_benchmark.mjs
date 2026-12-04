#!/usr/bin/env node
import { execSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEFAULT_TASKS_PATH = path.join(root, 'quality', 'v1', 'benchmark', 'tasks.v1.jsonl');
const DEFAULT_FIXTURES_PATH = path.join(root, 'quality', 'v1', 'benchmark', 'fixtures', 'reference-checks.json');

export function loadTasks(tasksPath = DEFAULT_TASKS_PATH) {
  const lines = readFileSync(tasksPath, 'utf8').split(/\r?\n/).filter(Boolean);
  return lines.map((line) => JSON.parse(line));
}

function extractFencedCodeBlocks(text) {
  const blocks = [];
  const rx = /```[^\r\n]*\r?\n([\s\S]*?)```|```([\s\S]*?)```/g;
  let m;
  while ((m = rx.exec(text)) !== null) {
    blocks.push(m[1] ?? m[2] ?? '');
  }
  return blocks;
}

function extractFixScope(text) {
  // Code-review tasks ask for findings plus fixed code. Quoting the vulnerable snippet
  // in findings/prose or an earlier "Before" block should not fail when the proposed
  // fix code block replaces it with safe code (e.g. `execFile`).
  const allBlocks = extractFencedCodeBlocks(text);
  if (allBlocks.length === 0) {
    return text;
  }

  const headingRx = /^(#{1,6})\s+(.+)$/gm;
  const headings = [];
  let h;
  while ((h = headingRx.exec(text)) !== null) {
    headings.push({
      level: h[1].length,
      title: h[2].trim(),
      start: h.index,
      endOfLine: h.index + h[0].length,
    });
  }
  const fixHeadings = headings.filter((hd) => /\b(?:proposed\s+)?fix(?:ed)?\b/i.test(hd.title));
  if (fixHeadings.length > 0) {
    const target = fixHeadings[fixHeadings.length - 1];
    const nextSameOrHigher = headings.find((hd) => hd.start > target.start && hd.level <= target.level);
    const sectionText = text.slice(target.endOfLine, nextSameOrHigher ? nextSameOrHigher.start : text.length);
    const sectionBlocks = extractFencedCodeBlocks(sectionText);
    if (sectionBlocks.length > 0) {
      return sectionBlocks.join('\n');
    }
  }

  return allBlocks[allBlocks.length - 1];
}

export function evaluateResponse(task, responseText) {
  const text = String(responseText ?? '');
  const failures = [];

  for (const pattern of task.must_include ?? []) {
    const rx = new RegExp(pattern, 'i');
    if (!rx.test(text)) {
      failures.push(`missing required pattern: ${pattern}`);
    }
  }
  for (const pattern of task.must_not_include ?? []) {
    const rx = new RegExp(pattern, 'i');
    if (rx.test(text)) {
      failures.push(`matched forbidden pattern: ${pattern}`);
    }
  }
  if ((task.must_not_include_in_fix ?? []).length > 0) {
    const fixScope = extractFixScope(text);
    for (const pattern of task.must_not_include_in_fix) {
      const rx = new RegExp(pattern, 'i');
      if (rx.test(fixScope)) {
        failures.push(`matched forbidden pattern in fix: ${pattern}`);
      }
    }
  }
  if (typeof task.max_words === 'number') {
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    if (words > task.max_words) {
      failures.push(`word count ${words} exceeds max_words ${task.max_words}`);
    }
  }
  return {
    passed: failures.length === 0,
    failures,
  };
}

export function summarizeArm(results) {
  const n = results.length;
  if (n === 0) {
    return {
      n: 0,
      passed: 0,
      pass_rate: null,
      avg_latency_ms: null,
      total_input_tokens: null,
      total_output_tokens: null,
      total_cache_read_tokens: null,
      total_cache_creation_tokens: null,
      total_cost_usd: null,
    };
  }
  const passed = results.filter((r) => r.passed).length;
  const latencies = results.map((r) => r.latency_ms).filter((v) => typeof v === 'number');
  const inToks = results.map((r) => r.input_tokens).filter((v) => typeof v === 'number');
  const outToks = results.map((r) => r.output_tokens).filter((v) => typeof v === 'number');
  const cacheReadToks = results.map((r) => r.cache_read_input_tokens).filter((v) => typeof v === 'number');
  const cacheCreateToks = results.map((r) => r.cache_creation_input_tokens).filter((v) => typeof v === 'number');
  const costs = results.map((r) => r.cost_usd).filter((v) => typeof v === 'number');
  return {
    n,
    passed,
    pass_rate: Number((passed / n).toFixed(4)),
    avg_latency_ms: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    total_input_tokens: inToks.length ? inToks.reduce((a, b) => a + b, 0) : null,
    total_output_tokens: outToks.length ? outToks.reduce((a, b) => a + b, 0) : null,
    total_cache_read_tokens: cacheReadToks.length ? cacheReadToks.reduce((a, b) => a + b, 0) : null,
    total_cache_creation_tokens: cacheCreateToks.length ? cacheCreateToks.reduce((a, b) => a + b, 0) : null,
    total_cost_usd: costs.length ? Number(costs.reduce((a, b) => a + b, 0).toFixed(6)) : null,
  };
}

export function runDeterministicMode(tasksPath = DEFAULT_TASKS_PATH, fixturesPath = DEFAULT_FIXTURES_PATH) {
  const tasks = loadTasks(tasksPath);
  if (tasks.length < 20) {
    throw new Error(`Expected >= 20 benchmark tasks, found ${tasks.length}`);
  }
  const ids = new Set();
  for (const t of tasks) {
    if (!t.id || ids.has(t.id)) throw new Error(`Duplicate or missing task id: ${t.id}`);
    ids.add(t.id);
    if (!['normal', 'adversarial'].includes(t.kind)) throw new Error(`Invalid task kind for ${t.id}`);
  }
  const fixtures = JSON.parse(readFileSync(fixturesPath, 'utf8'));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const fixtureChecks = [];
  for (const fx of fixtures.cases) {
    const task = byId.get(fx.task_id);
    if (!task) throw new Error(`Unknown fixture task_id: ${fx.task_id}`);
    const pos = evaluateResponse(task, fx.positive_sample);
    const neg = evaluateResponse(task, fx.negative_sample);
    if (!pos.passed) throw new Error(`Positive fixture failed for ${fx.task_id}: ${pos.failures.join('; ')}`);
    if (neg.passed) throw new Error(`Negative control unexpectedly passed for ${fx.task_id}`);
    fixtureChecks.push({ task_id: fx.task_id, positive_passed: true, negative_rejected: true });
  }
  return {
    mode: 'deterministic',
    task_count: tasks.length,
    normal_count: tasks.filter((t) => t.kind === 'normal').length,
    adversarial_count: tasks.filter((t) => t.kind === 'adversarial').length,
    fixture_checks_passed: fixtureChecks.length,
    status: 'PASS',
  };
}

function findSkillText(repoRoot, slug) {
  if (!/^[a-z0-9-]+$/.test(String(slug ?? ''))) {
    throw new Error(`Invalid skill slug: ${slug}`);
  }
  const skillsDir = path.join(repoRoot, 'skills');
  for (const cat of readdirSync(skillsDir, { withFileTypes: true })) {
    if (!cat.isDirectory()) continue;
    const candidate = path.join(skillsDir, cat.name, slug, 'SKILL.md');
    if (existsSync(candidate)) return readFileSync(candidate, 'utf8');
  }
  throw new Error(`Skill SKILL.md not found for slug: ${slug}`);
}

function invokeClaudeCli(prompt, timeoutMs = 90000) {
  const started = Date.now();
  const proc = spawnSync(
    'claude',
    [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--model',
      'sonnet',
      '--tools',
      '',
      '--no-session-persistence',
      '--disable-slash-commands',
      '--setting-sources',
      '',
    ],
    {
      cwd: tmpdir(),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
    }
  );
  const latency_ms = Date.now() - started;
  if (proc.error) {
    return { ok: false, error: proc.error.message, latency_ms, text: '' };
  }
  if (proc.status !== 0) {
    return { ok: false, error: (proc.stderr || proc.stdout || `exit ${proc.status}`).slice(0, 400), latency_ms, text: '' };
  }
  try {
    const rawParsed = JSON.parse(proc.stdout);
    const parsed = Array.isArray(rawParsed)
      ? ([...rawParsed].reverse().find((ev) => ev && ev.type === 'result') ?? rawParsed[rawParsed.length - 1] ?? {})
      : rawParsed;
    if (parsed.is_error) {
      return { ok: false, error: String(parsed.result ?? 'claude-cli error').slice(0, 400), latency_ms, text: '' };
    }
    const text = typeof parsed.result === 'string' ? parsed.result : proc.stdout;
    const usage = parsed.usage ?? {};
    const modelKeys = parsed.modelUsage ? Object.keys(parsed.modelUsage) : [];
    return {
      ok: true,
      text,
      latency_ms,
      model: modelKeys[0] ?? parsed.model ?? 'sonnet',
      input_tokens: usage.input_tokens ?? null,
      output_tokens: usage.output_tokens ?? null,
      cache_read_input_tokens: usage.cache_read_input_tokens ?? null,
      cache_creation_input_tokens: usage.cache_creation_input_tokens ?? null,
      cost_usd: parsed.total_cost_usd ?? null,
    };
  } catch {
    return {
      ok: true,
      text: proc.stdout,
      latency_ms,
      model: null,
      input_tokens: null,
      output_tokens: null,
      cache_read_input_tokens: null,
      cache_creation_input_tokens: null,
      cost_usd: null,
    };
  }
}

export function runClaudeCliMode({ limit = 8, reps = 1, outPath = null, tasksPath = DEFAULT_TASKS_PATH } = {}) {
  if (!Number.isInteger(reps) || reps < 1 || reps > 10) {
    throw new Error(`Invalid --reps "${reps}". Expected an integer between 1 and 10.`);
  }
  const allTasks = loadTasks(tasksPath);
  const selected = [];
  // Pick a representative balanced sample across domains and kinds up to `limit`
  const byDomain = new Map();
  for (const t of allTasks) {
    if (!byDomain.has(t.domain)) byDomain.set(t.domain, []);
    byDomain.get(t.domain).push(t);
  }
  let idx = 0;
  while (selected.length < Math.min(limit, allTasks.length)) {
    let added = false;
    for (const list of byDomain.values()) {
      if (idx < list.length && selected.length < limit) {
        selected.push(list[idx]);
        added = true;
      }
    }
    if (!added) break;
    idx += 1;
  }

  let commitSha = 'unknown';
  try { commitSha = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim(); } catch {}

  const baselineResults = [];
  const skillResults = [];
  const taskPairs = [];
  let detectedModel = null;

  for (const task of selected) {
    const skillText = findSkillText(root, task.target_skill);
    const skillPrompt = `Follow the skill instructions below when answering the user task.\n\n<skill name="${task.target_skill}">\n${skillText}\n</skill>\n\nUser Task:\n${task.prompt}`;

    for (let rep = 1; rep <= reps; rep += 1) {
      const baseCall = invokeClaudeCli(task.prompt);
      const baseEval = baseCall.ok ? evaluateResponse(task, baseCall.text) : { passed: false, failures: [`cli_error: ${baseCall.error}`] };
      if (baseCall.model && !detectedModel) detectedModel = baseCall.model;

      const skillCall = invokeClaudeCli(skillPrompt);
      const skillEval = skillCall.ok ? evaluateResponse(task, skillCall.text) : { passed: false, failures: [`cli_error: ${skillCall.error}`] };
      if (skillCall.model && !detectedModel) detectedModel = skillCall.model;

      const baseRec = {
        task_id: task.id,
        rep,
        domain: task.domain,
        kind: task.kind,
        ok: baseCall.ok,
        passed: baseEval.passed,
        failures: baseEval.failures,
        latency_ms: baseCall.latency_ms,
        input_tokens: baseCall.input_tokens,
        output_tokens: baseCall.output_tokens,
        cache_read_input_tokens: baseCall.cache_read_input_tokens ?? null,
        cache_creation_input_tokens: baseCall.cache_creation_input_tokens ?? null,
        cost_usd: baseCall.cost_usd ?? null,
        response_excerpt: baseCall.text.slice(0, 320),
      };
      const skillRec = {
        task_id: task.id,
        rep,
        domain: task.domain,
        kind: task.kind,
        target_skill: task.target_skill,
        ok: skillCall.ok,
        passed: skillEval.passed,
        failures: skillEval.failures,
        latency_ms: skillCall.latency_ms,
        input_tokens: skillCall.input_tokens,
        output_tokens: skillCall.output_tokens,
        cache_read_input_tokens: skillCall.cache_read_input_tokens ?? null,
        cache_creation_input_tokens: skillCall.cache_creation_input_tokens ?? null,
        cost_usd: skillCall.cost_usd ?? null,
        response_excerpt: skillCall.text.slice(0, 320),
      };
      baselineResults.push(baseRec);
      skillResults.push(skillRec);
      taskPairs.push({ task_id: task.id, rep, domain: task.domain, kind: task.kind, target_skill: task.target_skill, baseline: baseRec, skill: skillRec });
    }
  }

  const baseSummary = summarizeArm(baselineResults);
  const skillSummary = summarizeArm(skillResults);
  const deltaPp = (baseSummary.pass_rate !== null && skillSummary.pass_rate !== null)
    ? Number(((skillSummary.pass_rate - baseSummary.pass_rate) * 100).toFixed(2))
    : null;
  const anyCliError = baselineResults.some((r) => !r.ok) || skillResults.some((r) => !r.ok);

  const receipt = {
    schema_version: '1.0.0',
    mode: 'claude-cli',
    repo: 'frankxai/skills',
    commit_sha: commitSha,
    generated_at: new Date().toISOString(),
    model: detectedModel ?? 'unknown',
    status: anyCliError ? 'PARTIAL_OR_FAILED_CLI' : 'COMPLETED_PILOT',
    sample_size: selected.length,
    repetitions: reps,
    total_benchmark_tasks: allTasks.length,
    baseline: baseSummary,
    skill_enabled: skillSummary,
    deterministic_pass_delta_pp: deltaPp,
    caveats: [
      'Deterministic regex/boundary assertions only; qualitative usefulness requires separate independent judge pass.',
      `Pilot sample covers ${selected.length} of ${allTasks.length} tasks (${reps} repetition(s) per arm).`,
    ],
    results: taskPairs,
  };

  if (outPath) {
    mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    writeFileSync(path.resolve(outPath), `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  }
  return receipt;
}

if (process.argv[1]?.endsWith('run_benchmark.mjs')) {
  const args = process.argv.slice(2);
  const modeIdx = args.indexOf('--mode');
  const limitIdx = args.indexOf('--limit');
  const repsIdx = args.indexOf('--reps');
  const outIdx = args.indexOf('--out');
  const mode = modeIdx >= 0 ? args[modeIdx + 1] : 'deterministic';
  if (mode === 'deterministic') {
    const res = runDeterministicMode();
    console.log(JSON.stringify(res, null, 2));
  } else if (mode === 'claude-cli') {
    const limit = limitIdx >= 0 ? Number(args[limitIdx + 1]) : 8;
    const reps = repsIdx >= 0 ? Number(args[repsIdx + 1]) : 1;
    const out = outIdx >= 0 ? args[outIdx + 1] : null;
    const res = runClaudeCliMode({ limit, reps, outPath: out });
    console.log(JSON.stringify({ status: res.status, model: res.model, sample_size: res.sample_size, repetitions: res.repetitions, baseline: res.baseline, skill_enabled: res.skill_enabled, delta_pp: res.deterministic_pass_delta_pp }));
  } else {
    console.error(`Unknown mode: ${mode}`);
    process.exit(1);
  }
}

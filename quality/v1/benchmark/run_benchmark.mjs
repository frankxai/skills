#!/usr/bin/env node
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

function sha256Text(text) {
  return createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

function findSkillLocation(repoRoot, slug) {
  if (!/^[a-z0-9-]+$/.test(String(slug ?? ''))) {
    throw new Error(`Invalid skill slug: ${slug}`);
  }
  const skillsDir = path.join(repoRoot, 'skills');
  for (const cat of readdirSync(skillsDir, { withFileTypes: true })) {
    if (!cat.isDirectory()) continue;
    const candidate = path.join(skillsDir, cat.name, slug, 'SKILL.md');
    if (existsSync(candidate)) {
      return {
        absPath: candidate,
        relGitPath: `skills/${cat.name}/${slug}/SKILL.md`,
      };
    }
  }
  throw new Error(`Skill SKILL.md not found for slug: ${slug}`);
}

function findCommittedSkillText(repoRoot, slug, commitSha) {
  if (!/^[a-z0-9-]+$/.test(String(slug ?? ''))) {
    throw new Error(`Invalid skill slug: ${slug}`);
  }
  if (existsSync(path.join(repoRoot, '.git'))) {
    if (!commitSha || !/^[0-9a-f]{40}$/i.test(commitSha)) {
      throw new Error(`Committed skill read requires 40-hex commit SHA for git repo, got "${commitSha}"`);
    }
    const files = execFileSync(
      'git',
      ['ls-tree', '-r', '--name-only', commitSha, '--', 'skills'],
      { cwd: repoRoot, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
    )
      .split(/\r?\n/)
      .filter(Boolean);
    const matches = files.filter((p) => {
      const parts = p.split('/');
      return parts.length === 4 && parts[0] === 'skills' && parts[2] === slug && parts[3] === 'SKILL.md';
    });
    if (matches.length !== 1) {
      throw new Error(`Committed SKILL.md not uniquely found in git tree at ${commitSha} for slug: ${slug}`);
    }
    return execFileSync('git', ['show', `${commitSha}:${matches[0]}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    });
  }
  const { absPath } = findSkillLocation(repoRoot, slug);
  return readFileSync(absPath, 'utf8');
}

function readCommittedTasksManifest(repoRoot, commitSha) {
  const relTasksPath = 'quality/v1/benchmark/tasks.v1.jsonl';
  if (existsSync(path.join(repoRoot, '.git'))) {
    if (!commitSha || !/^[0-9a-f]{40}$/i.test(commitSha)) {
      throw new Error(`Committed tasks manifest read requires 40-hex commit SHA, got "${commitSha}"`);
    }
    return execFileSync('git', ['show', `${commitSha}:${relTasksPath}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
    });
  }
  const absTasksPath = path.join(repoRoot, relTasksPath);
  if (!existsSync(absTasksPath)) {
    throw new Error(`Tasks manifest not found at ${absTasksPath}`);
  }
  return readFileSync(absTasksPath, 'utf8');
}

function parseStrictTasksJsonl(raw) {
  if (typeof raw !== 'string' || !raw || raw.charCodeAt(0) === 0xfeff) {
    throw new Error('Tasks manifest is empty or starts with BOM');
  }
  const lines = raw.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => JSON.parse(line));
}

function tasksMatchManifest(suppliedTasks, manifestTasks) {
  if (!Array.isArray(suppliedTasks) || suppliedTasks.length !== manifestTasks.length) return false;
  for (let i = 0; i < manifestTasks.length; i++) {
    if (JSON.stringify(suppliedTasks[i]) !== JSON.stringify(manifestTasks[i])) {
      return false;
    }
  }
  return true;
}

function hasDirtyBenchmarkInputs(repoRoot) {
  if (!existsSync(path.join(repoRoot, '.git'))) return false;
  try {
    const out = execFileSync(
      'git',
      ['status', '--porcelain', '--', 'skills', 'quality/v1/benchmark/tasks.v1.jsonl'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    return out.trim().length > 0;
  } catch {
    return true;
  }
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
  let commitSha = 'unknown';
  try { commitSha = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim(); } catch {}
  const dirtyWorktree = hasDirtyBenchmarkInputs(root);
  const usingDefaultTasks = path.resolve(tasksPath) === path.resolve(DEFAULT_TASKS_PATH) && existsSync(path.join(root, '.git'));
  const tasksRaw = usingDefaultTasks ? readCommittedTasksManifest(root, commitSha) : readFileSync(tasksPath, 'utf8');
  const allTasks = usingDefaultTasks ? parseStrictTasksJsonl(tasksRaw) : loadTasks(tasksPath);
  const tasksDigest = usingDefaultTasks ? sha256Text(tasksRaw) : null;
  const skillDigests = {};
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

  const baselineResults = [];
  const skillResults = [];
  const taskPairs = [];
  let detectedModel = null;

  for (const task of selected) {
    const skillText = findCommittedSkillText(root, task.target_skill, commitSha);
    skillDigests[task.target_skill] = sha256Text(skillText);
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
    dirty_worktree: dirtyWorktree,
    tasks_digest: tasksDigest,
    skill_digests: skillDigests,
    generated_at: new Date().toISOString(),
    model: detectedModel ?? 'unknown',
    status: anyCliError || dirtyWorktree ? 'PARTIAL_OR_FAILED_CLI' : 'COMPLETED_PILOT',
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

export function createApiProvider(providerName, env = process.env) {
  const name = String(providerName ?? '').toLowerCase();
  if (name === 'anthropic-api') {
    const key = env.ANTHROPIC_API_KEY;
    if (!key) throw new Error('ANTHROPIC_API_KEY is required for anthropic-api provider.');
    return {
      name: 'anthropic-api',
      family: 'anthropic',
      async invoke(prompt, model = 'claude-sonnet-4-5') {
        const started = Date.now();
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model, max_tokens: 1536, messages: [{ role: 'user', content: prompt }] }),
        });
        const data = await res.json();
        const latency_ms = Date.now() - started;
        if (!res.ok) return { ok: false, error: data?.error?.message ?? `HTTP ${res.status}`, latency_ms, text: '' };
        const text = Array.isArray(data.content) ? data.content.map((c) => c.text ?? '').join('\n') : '';
        return { ok: true, text, latency_ms, model: data.model ?? model, input_tokens: data.usage?.input_tokens ?? null, output_tokens: data.usage?.output_tokens ?? null, cache_read_input_tokens: data.usage?.cache_read_input_tokens ?? null, cache_creation_input_tokens: data.usage?.cache_creation_input_tokens ?? null, cost_usd: null };
      },
    };
  }
  if (name === 'openai-api') {
    const key = env.OPENAI_API_KEY;
    if (!key) throw new Error('OPENAI_API_KEY is required for openai-api provider.');
    return {
      name: 'openai-api',
      family: 'openai',
      async invoke(prompt, model = 'gpt-4.1') {
        const started = Date.now();
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }),
        });
        const data = await res.json();
        const latency_ms = Date.now() - started;
        if (!res.ok) return { ok: false, error: data?.error?.message ?? `HTTP ${res.status}`, latency_ms, text: '' };
        const text = data.choices?.[0]?.message?.content ?? '';
        return { ok: true, text, latency_ms, model: data.model ?? model, input_tokens: data.usage?.prompt_tokens ?? null, output_tokens: data.usage?.completion_tokens ?? null, cache_read_input_tokens: null, cache_creation_input_tokens: null, cost_usd: null };
      },
    };
  }
  if (name === 'gemini-api') {
    const key = env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is required for gemini-api provider.');
    return {
      name: 'gemini-api',
      family: 'google',
      async invoke(prompt, model = 'gemini-2.5-pro') {
        const started = Date.now();
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        });
        const data = await res.json();
        const latency_ms = Date.now() - started;
        if (!res.ok) return { ok: false, error: data?.error?.message ?? `HTTP ${res.status}`, latency_ms, text: '' };
        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('\n') ?? '';
        return { ok: true, text, latency_ms, model, input_tokens: data.usageMetadata?.promptTokenCount ?? null, output_tokens: data.usageMetadata?.candidatesTokenCount ?? null, cache_read_input_tokens: null, cache_creation_input_tokens: null, cost_usd: null };
      },
    };
  }
  throw new Error(`Unsupported API provider "${providerName}". Supported: anthropic-api, openai-api, gemini-api.`);
}

export async function runJudgedComparison({
  tasks,
  execProvider,
  judgeProvider,
  reps = 1,
  repoRoot = root,
  commitSha = null,
  releaseCard = null,
  testCounts = null,
  totalBenchmarkTasks = null,
} = {}) {
  if (!execProvider?.invoke || !judgeProvider?.invoke) {
    throw new Error('Both execProvider and judgeProvider must supply invoke(prompt).');
  }
  if (!execProvider.family || !judgeProvider.family || execProvider.family.toLowerCase() === judgeProvider.family.toLowerCase()) {
    throw new Error('Independent cross-provider judge required: judgeProvider.family must differ from execProvider.family.');
  }
  if (!Number.isInteger(reps) || reps < 1 || reps > 10) {
    throw new Error(`Invalid reps "${reps}". Expected 1..10.`);
  }

  const hasGit = existsSync(path.join(repoRoot, '.git'));
  let headSha = 'untracked';
  if (hasGit) {
    headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
  }
  const resolvedSha = commitSha ?? headSha;
  if (hasGit && resolvedSha.toLowerCase() !== headSha.toLowerCase()) {
    throw new Error(`Supplied commitSha (${resolvedSha}) does not match repo HEAD (${headSha})`);
  }

  const dirtyWorktree = hasDirtyBenchmarkInputs(repoRoot);
  const committedTasksRaw = readCommittedTasksManifest(repoRoot, resolvedSha);
  const manifestTasks = parseStrictTasksJsonl(committedTasksRaw);
  const activeTasks = tasks ?? manifestTasks;
  const manifestPinned = tasksMatchManifest(activeTasks, manifestTasks);
  const tasksDigest = manifestPinned ? sha256Text(committedTasksRaw) : null;
  const skillDigests = {};

  async function safeInvoke(provider, prompt) {
    const started = Date.now();
    try {
      const res = await provider.invoke(prompt);
      if (!res || typeof res !== 'object') {
        return { ok: false, error: 'provider returned non-object response', text: '', latency_ms: Date.now() - started };
      }
      return res;
    } catch (err) {
      return { ok: false, error: err?.message ?? String(err), text: '', latency_ms: Date.now() - started };
    }
  }

  const hasTextResponse = (call) => Boolean(call?.ok) && typeof call.text === 'string' && call.text.trim().length > 0;

  const baseResults = [];
  const skillResults = [];
  const taskPairs = [];
  const completedBase = [];
  const completedSkill = [];
  let incompleteRuns = 0;
  for (const task of activeTasks) {
    const skillText = findCommittedSkillText(repoRoot, task.target_skill, resolvedSha);
    skillDigests[task.target_skill] = sha256Text(skillText);
    const skillPrompt = `Follow the skill instructions below when answering the user task.\n\n<skill name="${task.target_skill}">\n${skillText}\n</skill>\n\nUser Task:\n${task.prompt}`;
    for (let rep = 1; rep <= reps; rep += 1) {
      const baseCall = await safeInvoke(execProvider, task.prompt);
      const skillCall = await safeInvoke(execProvider, skillPrompt);
      const baseHasText = hasTextResponse(baseCall);
      const skillHasText = hasTextResponse(skillCall);
      const baseDet = baseHasText ? evaluateResponse(task, baseCall.text) : { passed: false, failures: [`error: ${baseCall.error ?? 'empty execution response'}`] };
      const skillDet = skillHasText ? evaluateResponse(task, skillCall.text) : { passed: false, failures: [`error: ${skillCall.error ?? 'empty execution response'}`] };

      let jParsed = null;
      let hasValidJudge = false;
      if (baseHasText && skillHasText) {
        const judgePrompt = `Grade two candidate answers against this rubric strictly as JSON {"baseline_pass": boolean, "skill_pass": boolean}.\nRubric: ${task.rubric}\n\n[Candidate A]\n${baseCall.text}\n\n[Candidate B]\n${skillCall.text}`;
        const jCall = await safeInvoke(judgeProvider, judgePrompt);
        if (jCall.ok && typeof jCall.text === 'string') {
          try {
            const m = /\{[\s\S]*\}/.exec(jCall.text);
            if (m) jParsed = JSON.parse(m[0]);
          } catch {}
        }
        hasValidJudge =
          Boolean(jCall.ok) &&
          jParsed !== null &&
          typeof jParsed === 'object' &&
          !Array.isArray(jParsed) &&
          typeof jParsed.baseline_pass === 'boolean' &&
          typeof jParsed.skill_pass === 'boolean';
      }

      const pairComplete = baseHasText && skillHasText && hasValidJudge;
      if (!pairComplete) incompleteRuns += 1;
      const baseJudge = hasValidJudge ? jParsed.baseline_pass : null;
      const skillJudge = hasValidJudge ? jParsed.skill_pass : null;
      const baseFailures = [...baseDet.failures, ...(hasValidJudge ? (baseJudge ? [] : ['judge_failed']) : ['incomplete_or_invalid_judge'])];
      const skillFailures = [...skillDet.failures, ...(hasValidJudge ? (skillJudge ? [] : ['judge_failed']) : ['incomplete_or_invalid_judge'])];
      const baseRow = { task_id: task.id, rep, domain: task.domain, kind: task.kind, ok: pairComplete, passed: pairComplete && baseDet.passed && baseJudge === true, deterministic_passed: baseDet.passed, judge_passed: baseJudge, failures: baseFailures, latency_ms: baseCall.latency_ms, input_tokens: baseCall.input_tokens ?? null, output_tokens: baseCall.output_tokens ?? null, cost_usd: baseCall.cost_usd ?? null };
      const skillRow = { task_id: task.id, rep, domain: task.domain, kind: task.kind, target_skill: task.target_skill, ok: pairComplete, passed: pairComplete && skillDet.passed && skillJudge === true, deterministic_passed: skillDet.passed, judge_passed: skillJudge, failures: skillFailures, latency_ms: skillCall.latency_ms, input_tokens: skillCall.input_tokens ?? null, output_tokens: skillCall.output_tokens ?? null, cost_usd: skillCall.cost_usd ?? null };
      baseResults.push(baseRow);
      skillResults.push(skillRow);
      taskPairs.push({ task_id: task.id, rep, domain: task.domain, kind: task.kind, target_skill: task.target_skill, baseline: baseRow, skill: skillRow });
      if (pairComplete) {
        completedBase.push(baseRow);
        completedSkill.push(skillRow);
      }
    }
  }
  const baseSummary = summarizeArm(completedBase);
  const skillSummary = summarizeArm(completedSkill);
  const status = !dirtyWorktree && incompleteRuns === 0 && completedBase.length > 0 ? 'COMPLETED' : 'INCOMPLETE';
  return {
    schema_version: '1.1.0',
    mode: 'judged-comparison',
    repo: 'frankxai/skills',
    commit_sha: resolvedSha,
    dirty_worktree: dirtyWorktree,
    tasks_digest: tasksDigest,
    skill_digests: skillDigests,
    generated_at: new Date().toISOString(),
    status,
    incomplete_runs: incompleteRuns,
    total_benchmark_tasks: totalBenchmarkTasks ?? activeTasks.length,
    release_card: releaseCard,
    test_counts: testCounts,
    exec_provider: execProvider.name,
    exec_family: execProvider.family,
    judge_provider: judgeProvider.name,
    judge_family: judgeProvider.family,
    repetitions: reps,
    baseline: baseSummary,
    skill_enabled: skillSummary,
    delta_pp: status === 'COMPLETED' && baseSummary.pass_rate !== null && skillSummary.pass_rate !== null ? Number(((skillSummary.pass_rate - baseSummary.pass_rate) * 100).toFixed(2)) : null,
    results: taskPairs,
    arms: { baseline: baseResults, skill_enabled: skillResults },
  };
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

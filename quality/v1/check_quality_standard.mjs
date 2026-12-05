#!/usr/bin/env node
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inspectAblationReceipt } from '../../scripts/skill-scorecard.mjs';
import { validateSkillDir } from '../../scripts/validate-skills.mjs';

function findSkillDirs(skillsRoot) {
  const found = [];
  if (!existsSync(skillsRoot)) return found;
  for (const cat of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!cat.isDirectory()) continue;
    const catPath = path.join(skillsRoot, cat.name);
    if (existsSync(path.join(catPath, 'SKILL.md'))) {
      found.push({ slug: cat.name, dir: catPath });
      continue;
    }
    for (const entry of readdirSync(catPath, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(catPath, entry.name);
      if (existsSync(path.join(skillDir, 'SKILL.md'))) {
        found.push({ slug: entry.name, dir: skillDir });
      }
    }
  }
  return found.sort((a, b) => a.slug.localeCompare(b.slug));
}

function hasHeadingOrPhrase(text, rx) {
  return rx.test(text);
}

function readHeadSha(repoRoot) {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return 'untracked';
  }
}

function hasValidReleaseCard(card) {
  if (typeof card === 'string') return card.trim().length > 0;
  return Boolean(card && typeof card === 'object' && !Array.isArray(card) && Object.keys(card).length > 0);
}

function hasCleanTestCounts(counts) {
  return Boolean(
    counts &&
      typeof counts === 'object' &&
      !Array.isArray(counts) &&
      Number.isInteger(counts.passed) &&
      counts.passed > 0 &&
      Number.isInteger(counts.failed) &&
      counts.failed === 0
  );
}

function hasValidArmEvidence(arm, requireJudgeFields = false) {
  if (!arm || typeof arm !== 'object' || arm.ok !== true || typeof arm.passed !== 'boolean') return false;
  if (requireJudgeFields) {
    if (typeof arm.deterministic_passed !== 'boolean' || typeof arm.judge_passed !== 'boolean') return false;
    if (arm.passed !== (arm.deterministic_passed && arm.judge_passed)) return false;
  } else {
    if (arm.passed === true && (arm.deterministic_passed === false || arm.judge_passed === false)) return false;
    if (typeof arm.deterministic_passed === 'boolean' && typeof arm.judge_passed === 'boolean') {
      if (arm.passed !== (arm.deterministic_passed && arm.judge_passed)) return false;
    }
  }
  if (arm.passed === true) {
    return Array.isArray(arm.failures) && arm.failures.length === 0;
  }
  return (
    Array.isArray(arm.failures) &&
    arm.failures.length > 0 &&
    arm.failures.every((msg) => typeof msg === 'string' && msg.trim().length > 0)
  );
}

function hasValidHumanCalibration(cal) {
  return Boolean(
    cal &&
      typeof cal === 'object' &&
      !Array.isArray(cal) &&
      typeof cal.reviewer === 'string' &&
      cal.reviewer.trim().length > 0 &&
      typeof cal.calibrated_at === 'string' &&
      Number.isFinite(Date.parse(cal.calibrated_at)),
  );
}

function hasIndependentJudgeMetadata(doc) {
  if (typeof doc?.exec_provider !== 'string' || !doc.exec_provider.trim()) return false;
  if (typeof doc?.judge_provider !== 'string' || !doc.judge_provider.trim()) return false;
  if (doc.exec_provider.trim().toLowerCase() === doc.judge_provider.trim().toLowerCase()) return false;
  if (typeof doc?.exec_family !== 'string' || !doc.exec_family.trim()) return false;
  if (typeof doc?.judge_family !== 'string' || !doc.judge_family.trim()) return false;
  if (doc.exec_family.trim().toLowerCase() === doc.judge_family.trim().toLowerCase()) return false;
  return true;
}

function sha256Text(text) {
  return createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex');
}

function hasDirtyRepoInputs(repoRoot) {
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

function getExpectedSkillDigest(repoRoot, expectedSha, slug) {
  if (existsSync(path.join(repoRoot, '.git'))) {
    if (!expectedSha || !/^[0-9a-f]{40}$/i.test(expectedSha)) return null;
    try {
      const files = execFileSync(
        'git',
        ['ls-tree', '-r', '--name-only', expectedSha, '--', 'skills'],
        { cwd: repoRoot, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      )
        .split(/\r?\n/)
        .filter(Boolean);
      const matches = files.filter((p) => {
        const parts = p.split('/');
        return parts.length === 4 && parts[0] === 'skills' && parts[2] === slug && parts[3] === 'SKILL.md';
      });
      if (matches.length !== 1) return null;
      const committed = execFileSync(
        'git',
        ['show', `${expectedSha}:${matches[0]}`],
        { cwd: repoRoot, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
      );
      return sha256Text(committed);
    } catch {
      return null;
    }
  }
  const skillsDir = path.join(repoRoot, 'skills');
  if (!existsSync(skillsDir)) return null;
  for (const cat of readdirSync(skillsDir, { withFileTypes: true })) {
    if (!cat.isDirectory()) continue;
    const candidate = path.join(skillsDir, cat.name, slug, 'SKILL.md');
    if (existsSync(candidate)) {
      return sha256Text(readFileSync(candidate, 'utf8'));
    }
  }
  return null;
}

function loadExpectedTasks(repoRoot, expectedSha) {
  const relTasksPath = 'quality/v1/benchmark/tasks.v1.jsonl';
  let raw = null;
  if (existsSync(path.join(repoRoot, '.git'))) {
    if (!expectedSha || !/^[0-9a-f]{40}$/i.test(expectedSha)) return null;
    try {
      raw = execFileSync('git', ['show', `${expectedSha}:${relTasksPath}`], {
        cwd: repoRoot,
        encoding: 'utf8',
        maxBuffer: 4 * 1024 * 1024,
      });
    } catch {
      return null;
    }
  } else {
    const tasksFile = path.join(repoRoot, relTasksPath);
    if (!existsSync(tasksFile)) return null;
    raw = readFileSync(tasksFile, 'utf8');
  }

  const tasks = new Map();
  try {
    if (raw.charCodeAt(0) === 0xfeff) return null;
    const lines = raw.split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === '') {
      lines.pop();
    }
    for (const line of lines) {
      const row = JSON.parse(line);
      if (
        typeof row?.id !== 'string' ||
        !row.id ||
        row.id.trim() !== row.id ||
        typeof row?.target_skill !== 'string' ||
        !row.target_skill ||
        row.target_skill.trim() !== row.target_skill ||
        tasks.has(row.id)
      ) {
        return null;
      }
      tasks.set(row.id, row.target_skill);
    }
    return tasks.size > 0 ? { tasks, digest: sha256Text(raw) } : null;
  } catch {
    return null;
  }
}

export function collectBenchmarkedSkills(repoRoot, currentSha = null) {
  const benchDir = path.join(repoRoot, 'quality', 'v1', 'benchmark');
  const hasGit = existsSync(path.join(repoRoot, '.git'));
  const headSha = hasGit ? readHeadSha(repoRoot) : currentSha;
  const expectedSha = hasGit ? headSha : (currentSha ?? 'untracked');
  const shaMatchesHead = !hasGit || !currentSha || currentSha.toLowerCase() === headSha.toLowerCase();
  const shaPinnedCheck = shaMatchesHead && /^[0-9a-f]{40}$/i.test(expectedSha ?? '');
  const dirtyRepoInputs = hasGit ? hasDirtyRepoInputs(repoRoot) : false;
  const loadedTasks = loadExpectedTasks(repoRoot, expectedSha);
  const expectedTasks = loadedTasks?.tasks ?? null;
  const expectedTasksDigest = loadedTasks?.digest ?? null;
  const benchmarkedSkills = new Set();
  let hasRepoBenchmarkReceipt = false;
  if (!existsSync(benchDir)) {
    return { hasRepoBenchmarkReceipt, benchmarkedSkills };
  }
  for (const file of readdirSync(benchDir)) {
    if (!file.endsWith('.json') || !file.includes('receipt')) continue;
    try {
      const doc = JSON.parse(readFileSync(path.join(benchDir, file), 'utf8'));
      if (typeof doc?.status === 'string' && doc.status.startsWith('COMPLETED')) {
        hasRepoBenchmarkReceipt = true;
      }
      if (!shaPinnedCheck || dirtyRepoInputs || !expectedTasks || !expectedTasksDigest) {
        continue;
      }
      const isComplete = doc?.status === 'COMPLETED';
      const hasCleanProvenance =
        doc?.dirty_worktree === false &&
        typeof doc?.tasks_digest === 'string' &&
        doc.tasks_digest === expectedTasksDigest &&
        Boolean(doc?.skill_digests && typeof doc.skill_digests === 'object' && !Array.isArray(doc.skill_digests));
      const hasPinnedSha =
        typeof doc?.commit_sha === 'string' &&
        /^[0-9a-f]{40}$/i.test(doc.commit_sha) &&
        doc.commit_sha.toLowerCase() === expectedSha.toLowerCase();
      const results = Array.isArray(doc?.results) ? doc.results : [];
      const reps = doc?.repetitions;
      const hasValidReps = Number.isInteger(reps) && reps >= 1;
      const seenPairs = new Set();
      let allRowsMatchPairs = true;
      for (const r of results) {
        const id = typeof r?.task_id === 'string' ? r.task_id : '';
        const skill = typeof r?.target_skill === 'string' ? r.target_skill : '';
        const rep = r?.rep;
        if (
          !id ||
          expectedTasks.get(id) !== skill ||
          !hasValidReps ||
          !Number.isInteger(rep) ||
          rep < 1 ||
          rep > reps
        ) {
          allRowsMatchPairs = false;
          break;
        }
        const pairKey = `${id}\0${rep}`;
        if (seenPairs.has(pairKey)) {
          allRowsMatchPairs = false;
          break;
        }
        seenPairs.add(pairKey);
      }
      const noIncompleteFlag = doc?.incomplete_runs === 0;
      const expectedRowCount = hasValidReps ? expectedTasks.size * reps : -1;
      const uniqueTestedSkills = new Set(expectedTasks.values());
      const allSkillDigestsMatch =
        hasCleanProvenance &&
        [...uniqueTestedSkills].every((slug) => {
          const recorded = doc.skill_digests[slug];
          const expected = getExpectedSkillDigest(repoRoot, expectedSha, slug);
          return typeof recorded === 'string' && typeof expected === 'string' && recorded === expected;
        });
      const coversSuite =
        noIncompleteFlag &&
        hasValidReps &&
        doc?.total_benchmark_tasks === expectedTasks.size &&
        allRowsMatchPairs &&
        results.length === expectedRowCount &&
        seenPairs.size === expectedRowCount;
      const hasHumanCalibration = hasValidHumanCalibration(doc?.human_calibration);
      const hasIndependentJudge = hasIndependentJudgeMetadata(doc);
      const hasIndependentGrading = hasHumanCalibration || hasIndependentJudge;
      const requireJudgeFields = !hasHumanCalibration && hasIndependentJudge;
      const failuresRetained = results.every(
        (r) =>
          hasValidArmEvidence(r.baseline, requireJudgeFields) &&
          hasValidArmEvidence(r.skill, requireJudgeFields),
      );
      if (
        !isComplete ||
        !hasPinnedSha ||
        !hasCleanProvenance ||
        !allSkillDigestsMatch ||
        !hasValidReleaseCard(doc?.release_card) ||
        !hasCleanTestCounts(doc?.test_counts) ||
        !coversSuite ||
        !hasIndependentGrading ||
        !failuresRetained
      ) {
        continue;
      }

      const rowsBySkill = new Map();
      for (const row of results) {
        if (!row?.target_skill) continue;
        if (!rowsBySkill.has(row.target_skill)) rowsBySkill.set(row.target_skill, []);
        rowsBySkill.get(row.target_skill).push(row);
      }
      for (const [skillSlug, rows] of rowsBySkill) {
        const allOk = rows.every((r) => r.baseline?.ok === true && r.skill?.ok === true);
        const allSkillRowsPassed = rows.every((r) => r.skill?.passed === true);
        if (allOk && allSkillRowsPassed) {
          benchmarkedSkills.add(skillSlug);
        }
      }
    } catch {
      // Ignore malformed receipt files during summary collection
    }
  }
  return { hasRepoBenchmarkReceipt, benchmarkedSkills };
}

export function auditSkill(skillDir, slug, repoRoot, benchmarkContext = null) {
  const ctx = benchmarkContext ?? collectBenchmarkedSkills(repoRoot);
  const category = path.basename(path.dirname(skillDir));
  const validation = validateSkillDir(skillDir, category);
  const ablationStatus = inspectAblationReceipt(skillDir);
  const skillMd = readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
  const fm = fmMatch ? fmMatch[1] : '';
  const hasDesc = /^description:\s*.+/m.test(fm);
  const hasAntiTrigger = /not for|do not use|when not to|adjacent/i.test(skillMd);
  const hasIo = hasHeadingOrPhrase(skillMd, /##\s*inputs?|##\s*outputs?|##\s*what it produces|##\s*deliverable|returns?:/i) || existsSync(path.join(skillDir, 'manifest.json'));
  const hasDeps = hasHeadingOrPhrase(skillMd, /dependenc|prerequisit|requires|mcp|cli/i) || existsSync(path.join(skillDir, 'manifest.json'));
  const hasExamples = existsSync(path.join(skillDir, 'examples')) || hasHeadingOrPhrase(skillMd, /##\s*example|```/i);

  const evalsDir = path.join(skillDir, 'evals');
  let evalFiles = [];
  if (existsSync(evalsDir)) {
    evalFiles = readdirSync(evalsDir, { recursive: true }).map(String);
  }
  const hasNormalEval = evalFiles.some((f) => /task|trigger|normal|baseline|writes|case\.ya?ml|prompt\.md/i.test(f));
  const hasAdversarialEval = evalFiles.some((f) => /no-trigger|ignore|refus|adversarial|partial|negative/i.test(f));

  const hasEvidenceReq = hasHeadingOrPhrase(skillMd, /evidence|receipt|verify|verification|proof|test/i) || existsSync(path.join(skillDir, 'tests'));
  const hasPermissions = hasHeadingOrPhrase(skillMd, /permission|allowlist|least[- ]privilege|boundary|blast[- ]radius|human gate|budget|approval/i);
  const hasPlatformCompat = existsSync(path.join(repoRoot, 'docs', 'INSTALL_ALL_PLATFORMS.md')) || existsSync(path.join(repoRoot, '.claude-plugin', 'plugin.json'));
  const hasFailureHandling = hasHeadingOrPhrase(skillMd, /fail|fallback|missing|missing tool|refuse|escalat|recover|stop/i);
  const hasInstallDocs = existsSync(path.join(repoRoot, 'README.md')) && validation.ok && validation.security.passed;
  const hasOwner = existsSync(path.join(repoRoot, 'SUPPORT.md')) && existsSync(path.join(repoRoot, '.claude-plugin', 'plugin.json'));
  const releaseEvidenceStatus =
    ctx.benchmarkedSkills.has(slug)
      ? 'VERIFIED'
      : ablationStatus === 'passed' || ctx.hasRepoBenchmarkReceipt
        ? 'PARTIAL'
        : 'MISSING';

  const criteria = {
    '01_professional_job': hasDesc && hasAntiTrigger ? 'VERIFIED' : hasDesc ? 'PARTIAL' : 'MISSING',
    '02_clear_io': hasIo ? 'VERIFIED' : 'MISSING',
    '03_explicit_dependencies': hasDeps ? 'VERIFIED' : 'PARTIAL',
    '04_reproducible_examples': existsSync(path.join(skillDir, 'examples')) ? 'VERIFIED' : hasExamples ? 'PARTIAL' : 'MISSING',
    '05_normal_and_adversarial_evals': hasNormalEval && hasAdversarialEval ? 'VERIFIED' : evalFiles.length > 0 ? 'PARTIAL' : 'MISSING',
    '06_evidence_requirements': hasEvidenceReq ? 'VERIFIED' : 'MISSING',
    '07_permission_boundaries': hasPermissions ? 'VERIFIED' : 'MISSING',
    '08_platform_compatibility': hasPlatformCompat ? 'VERIFIED' : 'MISSING',
    '09_failure_handling': hasFailureHandling ? 'VERIFIED' : 'MISSING',
    '10_installation_docs': hasInstallDocs ? 'VERIFIED' : 'MISSING',
    '11_maintenance_ownership': hasOwner ? 'VERIFIED' : 'MISSING',
    '12_versioned_release_evidence': releaseEvidenceStatus,
  };

  const vals = Object.values(criteria);
  return {
    slug,
    path: path.relative(repoRoot, skillDir).replace(/\\/g, '/'),
    static_security: validation.security.passed ? 'pass' : 'fail',
    turn0_tokens: validation.metrics.descriptionTokens,
    body_lines: validation.metrics.bodyLines,
    ablation_status: ablationStatus,
    verified_count: vals.filter((v) => v === 'VERIFIED').length,
    partial_count: vals.filter((v) => v === 'PARTIAL').length,
    missing_count: vals.filter((v) => v === 'MISSING').length,
    criteria,
  };
}

export function auditRepo(repoRoot) {
  const sha = readHeadSha(repoRoot);
  const benchmarkContext = collectBenchmarkedSkills(repoRoot, sha);
  const skills = findSkillDirs(path.join(repoRoot, 'skills')).map(({ slug, dir }) =>
    auditSkill(dir, slug, repoRoot, benchmarkContext)
  );
  return {
    schema_version: '1.1.0',
    repo: 'frankxai/skills',
    commit_sha: sha,
    generated_at: new Date().toISOString(),
    total_skills: skills.length,
    fully_verified_12_of_12: skills.filter((s) => s.verified_count === 12).length,
    skills,
  };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('check_quality_standard.mjs')) {
  const args = process.argv.slice(2);
  const repoIdx = args.indexOf('--repo');
  const outIdx = args.indexOf('--out');
  const repoRoot = path.resolve(repoIdx >= 0 ? args[repoIdx + 1] : '.');
  const report = auditRepo(repoRoot);
  if (outIdx >= 0) {
    const outPath = path.resolve(args[outIdx + 1]);
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
  console.log(JSON.stringify({ total_skills: report.total_skills, fully_verified_12_of_12: report.fully_verified_12_of_12, commit_sha: report.commit_sha }));
}

#!/usr/bin/env node
// Deterministic skill scorecard generator and staleness checker.
// Schema: starlight.skills-scorecard.v1
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSkillDir } from './validate-skills.mjs';

const REPO_ROOT = path.join(import.meta.dirname, '..');
const DEFAULT_SKILLS_ROOT = path.join(REPO_ROOT, 'skills');
const DEFAULT_OUT_FILE = path.join(REPO_ROOT, 'SKILLS-SCORECARD.json');

const asciiSort = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function hasAnyRegularFile(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (hasAnyRegularFile(p)) return true;
    } else if (e.isFile()) {
      return true;
    }
  }
  return false;
}

export function countEvalCases(skillDir) {
  const evalsDir = path.join(skillDir, 'evals');
  if (!fs.existsSync(evalsDir) || !fs.statSync(evalsDir).isDirectory()) return 0;

  let count = 0;
  for (const e of fs.readdirSync(evalsDir, { withFileTypes: true })) {
    const full = path.join(evalsDir, e.name);
    if (e.isDirectory()) {
      if (hasAnyRegularFile(full)) count++;
    } else if (e.isFile()) {
      const ext = path.extname(e.name).toLowerCase();
      if (e.name.toLowerCase() !== 'readme.md' && ['.yaml', '.yml', '.json', '.md'].includes(ext)) {
        count++;
      }
    }
  }
  return count;
}

export function findUnitTestFiles(skillDir) {
  const found = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name.endsWith('.test.mjs')) {
        found.push(path.relative(skillDir, full).replace(/\\/g, '/'));
      }
    }
  }
  walk(skillDir);
  return found.sort(asciiSort);
}

export function parseTapSummary(output) {
  const passMatch = output.match(/^# pass (\d+)$/m);
  const failMatch = output.match(/^# fail (\d+)$/m);
  const cancelMatch = output.match(/^# cancelled (\d+)$/m);
  const passed = passMatch ? Number(passMatch[1]) : 0;
  const failed = (failMatch ? Number(failMatch[1]) : 0) + (cancelMatch ? Number(cancelMatch[1]) : 0);
  return { passed, failed };
}

export function runSkillTests(skillDir, testRelPaths) {
  if (testRelPaths.length === 0) return { passed: 0, failed: 0, exitCode: 0 };
  const absPaths = testRelPaths.map((rel) => path.join(skillDir, rel));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...absPaths], {
    cwd: skillDir,
    encoding: 'utf8',
    env,
  });
  const combined = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  const counts = parseTapSummary(combined);
  if ((res.status ?? 1) !== 0 && counts.failed === 0) {
    counts.failed = 1;
  }
  return { ...counts, exitCode: res.status ?? 1 };
}

function hasValidSignature(sig) {
  if (typeof sig === 'string') return sig.trim().length > 0;
  if (sig && typeof sig === 'object' && !Array.isArray(sig)) {
    const token = sig.digest ?? sig.value ?? sig.signature;
    return typeof token === 'string' && token.trim().length > 0;
  }
  return false;
}

export function inspectAblationReceipt(skillDir) {
  const receiptFile = path.join(skillDir, 'receipts', 'ablation.receipt.json');
  if (!fs.existsSync(receiptFile)) return 'not-yet-run';

  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(receiptFile, 'utf8'));
  } catch {
    return 'invalid';
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'invalid';
  if (doc.schemaVersion !== 1 && doc.schema !== 'starlight.ablation-receipt.v1') return 'invalid';
  if (!hasValidSignature(doc.signature)) return 'unsigned';

  const validRates =
    Number.isFinite(doc.baselinePassRate) &&
    Number.isFinite(doc.treatmentPassRate) &&
    doc.treatmentPassRate > doc.baselinePassRate;
  const cleanSecurity = Number.isInteger(doc.securityCritical) && doc.securityCritical === 0;
  const independentGrader =
    typeof doc.makerModel === 'string' &&
    typeof doc.graderModel === 'string' &&
    doc.makerModel.trim().length > 0 &&
    doc.graderModel.trim().length > 0 &&
    doc.makerModel.trim().toLowerCase() !== doc.graderModel.trim().toLowerCase();

  return validRates && cleanSecurity && independentGrader ? 'passed' : 'failed';
}

export function buildScorecard({ root = DEFAULT_SKILLS_ROOT, runTests = true } = {}) {
  const skills = [];
  const categories = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort(asciiSort);

  for (const category of categories) {
    const catDir = path.join(root, category);
    const slugs = fs
      .readdirSync(catDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort(asciiSort);

    for (const slug of slugs) {
      const dir = path.join(catDir, slug);
      const validation = validateSkillDir(dir, category);
      const unitTestFiles = findUnitTestFiles(dir);
      const testResult = runTests
        ? runSkillTests(dir, unitTestFiles)
        : { passed: 0, failed: 0, exitCode: 0 };
      const evalCasesCount = countEvalCases(dir);
      const ablationStatus = inspectAblationReceipt(dir);

      skills.push({
        id: `${category}/${slug}`,
        category,
        slug,
        valid: validation.ok,
        errors: validation.errors.length,
        warnings: validation.warnings.length,
        staticSecurity: validation.security.passed ? 'pass' : 'fail',
        turn0Tokens: validation.metrics.descriptionTokens,
        bodyLines: validation.metrics.bodyLines,
        unitTestFiles,
        unitTestsPassed: testResult.passed,
        unitTestsFailed: testResult.failed,
        evalCasesCount,
        ablationStatus,
      });
    }
  }

  skills.sort((a, b) => asciiSort(a.id, b.id));

  const summary = {
    totalSkills: skills.length,
    validSkills: skills.filter((s) => s.valid).length,
    securityCleanSkills: skills.filter((s) => s.staticSecurity === 'pass').length,
    skillsWithUnitTests: skills.filter((s) => s.unitTestFiles.length > 0).length,
    unitTestsPassed: skills.reduce((sum, s) => sum + s.unitTestsPassed, 0),
    unitTestsFailed: skills.reduce((sum, s) => sum + s.unitTestsFailed, 0),
    skillsWithEvals: skills.filter((s) => s.evalCasesCount > 0).length,
    totalEvalCases: skills.reduce((sum, s) => sum + s.evalCasesCount, 0),
    skillsWithAblationReceipt: skills.filter((s) => s.ablationStatus === 'passed').length,
    totalTurn0Tokens: skills.reduce((sum, s) => sum + s.turn0Tokens, 0),
  };

  return {
    schema: 'starlight.skills-scorecard.v1',
    summary,
    skills,
  };
}

export function formatScorecard(scorecard) {
  return JSON.stringify(scorecard, null, 2) + '\n';
}

function parseArgs(argv) {
  const opts = {
    write: false,
    check: false,
    root: DEFAULT_SKILLS_ROOT,
    out: DEFAULT_OUT_FILE,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--write') opts.write = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--root') opts.root = path.resolve(argv[++i] ?? '');
    else if (arg === '--out') opts.out = path.resolve(argv[++i] ?? '');
    else throw new Error(`unknown option: ${arg}`);
  }
  if (opts.write && opts.check) {
    throw new Error('--write and --check cannot be used together');
  }
  return opts;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`ERROR ${err.message}`);
    process.exit(2);
  }

  const scorecard = buildScorecard({ root: opts.root, runTests: true });
  const rendered = formatScorecard(scorecard);

  if (opts.write) {
    fs.writeFileSync(opts.out, rendered, 'utf8');
    console.log(
      `Wrote ${path.basename(opts.out)}: ${scorecard.summary.totalSkills} skills, ${scorecard.summary.unitTestsPassed} unit tests passed, ${scorecard.summary.unitTestsFailed} failed, ${scorecard.summary.totalEvalCases} eval cases`,
    );
    return;
  }

  if (opts.check) {
    if (!fs.existsSync(opts.out)) {
      console.error(`STALE ${path.basename(opts.out)} is missing; run node scripts/skill-scorecard.mjs --write`);
      process.exit(1);
    }
    const existing = fs.readFileSync(opts.out, 'utf8').replace(/\r\n/g, '\n');
    if (existing !== rendered) {
      console.error(`STALE ${path.basename(opts.out)} differs from current skill state; run node scripts/skill-scorecard.mjs --write`);
      process.exit(1);
    }
    console.log(`OK ${path.basename(opts.out)} is up to date (${scorecard.summary.totalSkills} skills)`);
    return;
  }

  process.stdout.write(rendered);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const selfPath = path.resolve(fileURLToPath(import.meta.url));
  const argPath = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? selfPath.toLowerCase() === argPath.toLowerCase()
    : selfPath === argPath;
})();

if (isMain) {
  main();
}

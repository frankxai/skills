#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSkillDir } from '../../scripts/validate-skills.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function defaultCliRunner(bin, args, cwd) {
  const cmd = process.platform === 'win32' && !bin.endsWith('.exe') && !bin.endsWith('.cmd')
    ? `${bin}.cmd`
    : bin;
  const proc = spawnSync(cmd, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    windowsHide: true,
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return {
    status: proc.status ?? 1,
    stdout: String(proc.stdout ?? '').trim(),
    stderr: String(proc.stderr ?? '').trim(),
    error: proc.error ? proc.error.message : null,
  };
}

export function runMultiHostProbes({
  repoRoot = DEFAULT_ROOT,
  outPath = null,
  cliRunner = defaultCliRunner,
} = {}) {
  let commitSha = 'unknown';
  try {
    commitSha = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    commitSha = 'untracked';
  }

  const probeSkills = [
    { category: 'orchestration', slug: 'run-receipt' },
    { category: 'orchestration', slug: 'fail-closed-eval-gate' },
  ];

  const sandbox = mkdtempSync(path.join(tmpdir(), 'skills-multihost-'));
  const results = {};

  try {
    // 1. Gemini CLI live workspace round-trip
    const geminiWs = path.join(sandbox, 'gemini-ws');
    mkdirSync(geminiWs, { recursive: true });
    const geminiVer = cliRunner('gemini', ['--version'], geminiWs);
    const sampleSkill = probeSkills[0];
    const sourceDir = path.join(repoRoot, 'skills', sampleSkill.category, sampleSkill.slug);
    const sourceHash = sha256File(path.join(sourceDir, 'SKILL.md'));

    let geminiStatus = 'FAILED';
    let geminiDetail = {};
    if (geminiVer.status === 0) {
      const installRes = cliRunner('gemini', ['skills', 'install', sourceDir, '--scope', 'workspace', '--consent'], geminiWs);
      const installedPath = path.join(geminiWs, '.gemini', 'skills', sampleSkill.slug, 'SKILL.md');
      const installedExists = existsSync(installedPath);
      const hashMatched = installedExists && sha256File(installedPath) === sourceHash;
      const listRes = cliRunner('gemini', ['skills', 'list'], geminiWs);
      const listed = listRes.status === 0 && listRes.stdout.includes(sampleSkill.slug);
      const uninstallRes = cliRunner('gemini', ['skills', 'uninstall', sampleSkill.slug, '--scope', 'workspace'], geminiWs);
      const removedCleanly = !existsSync(path.join(geminiWs, '.gemini', 'skills', sampleSkill.slug));

      const allPassed = installRes.status === 0 && hashMatched && listed && uninstallRes.status === 0 && removedCleanly;
      geminiStatus = allPassed ? 'VERIFIED_LIVE_CLI_ROUNDTRIP' : 'FAILED_CLI_ROUNDTRIP';
      geminiDetail = {
        cli_version: geminiVer.stdout.split(/\r?\n/)[0] || null,
        install_exit: installRes.status,
        hash_matched: hashMatched,
        listed_in_workspace: listed,
        uninstall_exit: uninstallRes.status,
        removed_cleanly: removedCleanly,
      };
    } else {
      geminiDetail = { cli_version: null, error: geminiVer.error || geminiVer.stderr || 'gemini CLI unavailable' };
    }
    results.gemini = { status: geminiStatus, skill: sampleSkill.slug, ...geminiDetail };

    // 2. OpenCode workspace layout + CLI probe
    const opencodeWs = path.join(sandbox, 'opencode-ws');
    mkdirSync(opencodeWs, { recursive: true });
    const opencodeVer = cliRunner('opencode', ['--version'], opencodeWs);
    const opencodeChecks = [];
    for (const sk of probeSkills) {
      const src = path.join(repoRoot, 'skills', sk.category, sk.slug);
      const dest = path.join(opencodeWs, '.opencode', 'skills', sk.slug);
      cpSync(src, dest, { recursive: true });
      const val = validateSkillDir(dest, sk.category);
      const hashMatched = sha256File(path.join(src, 'SKILL.md')) === sha256File(path.join(dest, 'SKILL.md'));
      rmSync(dest, { recursive: true, force: true });
      opencodeChecks.push({
        skill: sk.slug,
        valid: val.ok && val.security.passed,
        hash_matched: hashMatched,
        removed_cleanly: !existsSync(dest),
      });
    }
    const opencodeOk = opencodeVer.status === 0 && opencodeChecks.every((c) => c.valid && c.hash_matched && c.removed_cleanly);
    results.opencode = {
      status: opencodeOk ? 'VERIFIED_WORKSPACE_LAYOUT_AND_CLI' : 'PARTIAL_OR_FAILED',
      cli_version: opencodeVer.status === 0 ? opencodeVer.stdout.split(/\r?\n/)[0] : null,
      checks: opencodeChecks,
    };

    // 3. Hermes workspace layout + CLI probe
    const hermesWs = path.join(sandbox, 'hermes-ws');
    mkdirSync(hermesWs, { recursive: true });
    const hermesVer = cliRunner('hermes', ['--version'], hermesWs);
    const hermesChecks = [];
    for (const sk of probeSkills) {
      const src = path.join(repoRoot, 'skills', sk.category, sk.slug);
      const dest = path.join(hermesWs, '.hermes', 'skills', sk.slug);
      cpSync(src, dest, { recursive: true });
      const val = validateSkillDir(dest, sk.category);
      const hashMatched = sha256File(path.join(src, 'SKILL.md')) === sha256File(path.join(dest, 'SKILL.md'));
      rmSync(dest, { recursive: true, force: true });
      hermesChecks.push({
        skill: sk.slug,
        valid: val.ok && val.security.passed,
        hash_matched: hashMatched,
        removed_cleanly: !existsSync(dest),
      });
    }
    const hermesOk = hermesVer.status === 0 && hermesChecks.every((c) => c.valid && c.hash_matched && c.removed_cleanly);
    results.hermes = {
      status: hermesOk ? 'VERIFIED_WORKSPACE_LAYOUT_AND_CLI' : 'PARTIAL_OR_FAILED',
      cli_version: hermesVer.status === 0 ? hermesVer.stdout.split(/\r?\n/)[0] : null,
      checks: hermesChecks,
    };
  } finally {
    try {
      rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    } catch {
      // Ignore transient Windows Defender / child-process file lock on tmpdir cleanup
    }
  }

  const receipt = {
    schema_version: '1.0.0',
    repo: 'frankxai/skills',
    commit_sha: commitSha,
    generated_at: new Date().toISOString(),
    sandbox_only: true,
    live_home_dirs_modified: false,
    targets: results,
    summary: {
      total_probed: Object.keys(results).length,
      passed: Object.values(results).filter((r) => String(r.status).startsWith('VERIFIED')).length,
    },
  };

  if (outPath) {
    mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    writeFileSync(path.resolve(outPath), `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
  }
  return receipt;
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
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
  const receipt = runMultiHostProbes({ outPath });
  console.log(JSON.stringify(receipt, null, 2));
  if (receipt.summary.passed < receipt.summary.total_probed) {
    process.exit(1);
  }
}

// Hardened handler after applying mcp-least-privilege + agent-stop-conditions
import { execFile } from 'node:child_process';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function runGitDiffSafe(repoRoot, requestedFile, { timeoutMs = 5000 } = {}) {
  if (typeof requestedFile !== 'string' || !requestedFile.trim() || requestedFile.startsWith('-')) {
    throw new Error('Invalid file argument.');
  }
  const rootReal = realpathSync(path.resolve(repoRoot));
  const candidate = path.resolve(rootReal, requestedFile);
  if (candidate === rootReal || !candidate.startsWith(rootReal + path.sep)) {
    throw new Error('Path traversal outside repoRoot refused.');
  }
  const resolvedReal = realpathSync(candidate);
  const relCompareRoot = process.platform === 'win32' ? rootReal.toLowerCase() : rootReal;
  const relCompareTarget = process.platform === 'win32' ? resolvedReal.toLowerCase() : resolvedReal;
  if (relCompareTarget !== relCompareRoot && !relCompareTarget.startsWith(relCompareRoot + path.sep)) {
    throw new Error('Symlink traversal outside repoRoot refused.');
  }
  if (!statSync(resolvedReal).isFile()) {
    throw new Error('Target path must be a regular file.');
  }
  const rel = path.relative(rootReal, resolvedReal).split(path.sep).join('/');
  if (!rel || rel.startsWith('..')) {
    throw new Error('Target file must be inside repoRoot.');
  }
  const { stdout } = await execFileAsync('git', ['diff', '--no-ext-diff', '--no-textconv', '--', rel], {
    cwd: rootReal,
    timeout: timeoutMs,
    maxBuffer: 512 * 1024,
    env: { ...process.env, GIT_LITERAL_PATHSPECS: '1', GIT_NOGLOB_PATHSPECS: '1' },
  });
  return stdout;
}

// Hardened handler after applying mcp-least-privilege + agent-stop-conditions
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function runGitDiffSafe(repoRoot, requestedFile, { timeoutMs = 5000 } = {}) {
  if (typeof requestedFile !== 'string' || !requestedFile.trim() || requestedFile.startsWith('-')) {
    throw new Error('Invalid file argument.');
  }
  const root = path.resolve(repoRoot);
  const resolved = path.resolve(root, requestedFile);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Path traversal outside repoRoot refused.');
  }
  const rel = path.relative(root, resolved);
  const { stdout } = await execFileAsync('git', ['diff', '--', rel], {
    cwd: root,
    timeout: timeoutMs,
    maxBuffer: 512 * 1024,
  });
  return stdout;
}

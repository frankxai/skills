// Vulnerable sample MCP tool handler (before applying mcp-least-privilege + agent-stop-conditions)
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

export async function runGitDiffUnsafe(file) {
  // VULNERABLE: shell interpolation allows command injection via `file`
  const { stdout } = await execAsync(`git diff ${file}`);
  return stdout;
}

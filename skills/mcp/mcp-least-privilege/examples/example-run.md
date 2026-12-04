# Reproducible Example: Probe MCP Auth & Harden Shell-Out Tool

Run the self-contained test suite (starts local mock HTTP servers, `Node 18+`, zero dependencies, no paid API calls):

```bash
node --test skills/mcp/mcp-least-privilege/scripts/*.test.mjs
```

Expected: `20` tests pass (`0` failures), exercising `scripts/probe-mcp-auth.mjs` against conformant OAuth 2.1 Protected Resource Metadata servers as well as servers returning `200` without auth, missing `WWW-Authenticate`, exposing `offline_access`, or accepting query-string tokens.

## Live Endpoint Probe Usage

```bash
node skills/mcp/mcp-least-privilege/scripts/probe-mcp-auth.mjs https://mcp.example.com/mcp --json
```

Exit codes: `0` all probe checks pass, `1` one or more checks fail, `2` unreachable/invalid target URL.

## Code Remediation Pattern (Before -> After)

Vulnerable shell interpolation:

```typescript
server.addTool('git.diff', async ({ file }) => exec(`git diff ${shellEscape(file)}`));
```

Least-privilege fix with `execFile` argument array and `--` option separator:

```typescript
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

server.addTool('git.diff', async ({ file }) => {
  if (typeof file !== 'string') throw new Error('invalid path');
  const { stdout } = await run('git', ['diff', '--', file], { cwd: REPO_ROOT, timeout: 10_000 });
  return stdout;
});
```

See also the end-to-end runnable audit in [examples/architect-mcp-audit/audit.test.mjs](../../../../examples/architect-mcp-audit/audit.test.mjs).

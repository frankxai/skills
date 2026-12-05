# Mission Brief — Architecture (Decompose Strategy)

## Intent
Audit `sample-server.mjs` for command injection, path traversal, and unbounded execution, then produce a hardened replacement with deterministic tests.

## Context & Prerequisites
- Skills: `mcp-least-privilege`, `agent-stop-conditions`, `run-receipt`
- Runtime: Node.js 22+

## Acceptance Criteria
1. Replace shell interpolation (`exec`) with `execFile('git', ['diff', '--', rel], { cwd, timeout, maxBuffer })`.
2. Reject leading-dash option injection and path traversal outside `repoRoot`.
3. Enforce bounded timeout and output buffer ceiling.
4. Prove both positive and negative cases pass via `node --test`.

# Example Project: Architect MCP Security & Stop-Condition Audit

Install-to-first-result walkthrough combining `@frankxai/prompt-engine` lifecycle compilation with `starlight-architect` skills (`mcp-least-privilege` + `agent-stop-conditions` + `run-receipt`).

## What This Demonstrates
1. **Before (`before-prompt.md`):** A vague prompt asking an AI assistant to "make our MCP git tool faster and deploy it."
2. **Vulnerable Target (`sample-server.mjs`):** Uses shell string interpolation (`exec("git diff " + file)`) and unbounded retries.
3. **Compiled Mission (`compiled-mission.md`):** Strategy-selected mission brief with least-privilege checks, stop-condition bounds, and acceptance criteria.
4. **Hardened Output (`fixed-server.mjs`):** Uses `execFile` with an argument array, `--` separator, allowlisted paths, and bounded timeout/retries.
5. **Audit Receipt (`run-receipt.example.json`):** Deterministic proof of checks run and pass/fail state.

## Run Locally (Zero Paid API Calls)
```bash
node --test examples/architect-mcp-audit/audit.test.mjs
```

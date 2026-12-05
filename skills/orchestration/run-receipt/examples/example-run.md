# Reproducible Example: Emit and Audit a Run Receipt

When an autonomous run finishes, fails, or is audited, emit a structured receipt separating lifecycle `state` (`queued`, `running`, `completed`, `failed`), `execution_id`, `humanPrincipal`, and `evidence_ref`.

## Example Receipt (Verified Against `examples/architect-mcp-audit/run-receipt.example.json`)

```json
{
  "schema_version": "1.0.0",
  "execution_id": "exec-architect-mcp-audit-001",
  "state": "completed",
  "humanPrincipal": "maintainer@example.com",
  "action": {
    "type": "tool.security.remediation",
    "riskLevel": "medium",
    "reversible": true
  },
  "checks": [
    { "name": "no-shell-exec-interpolation", "passed": true },
    { "name": "execFile-argument-array", "passed": true },
    { "name": "path-allowlist-enforced", "passed": true },
    { "name": "bounded-timeout-and-retries", "passed": true }
  ],
  "evidence_ref": "examples/architect-mcp-audit/audit.test.mjs",
  "not_observed": []
}
```

## Verify Locally (Zero Paid API Calls)

```bash
node --test examples/architect-mcp-audit/audit.test.mjs
```

If using Obsigna for Ed25519 signing and hash-chaining outside the agent process:

```bash
obsigna receipt verify
```

If the signing daemon is not running, mark the local receipt `"verification": "UNVERIFIED_NO_DAEMON"` and do **not** report the chain as tamper-evident.

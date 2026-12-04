# Reproducible Example: Lint Policy & Convert to Claude Code Permissions

Run from the repository root (`Node 18+`, zero dependencies, no paid API calls):

```bash
node skills/orchestration/tool-allowlist/scripts/lint-policy.mjs \
  skills/orchestration/tool-allowlist/scripts/fixtures/good.policy.json
```

Expected output (exit `0`):

```text
skills/orchestration/tool-allowlist/scripts/fixtures/good.policy.json: 0 error(s), 0 warning(s)
```

Convert the validated policy to a Claude Code `permissions` object (`defaultMode: "dontAsk"`):

```bash
node skills/orchestration/tool-allowlist/scripts/to-claude-settings.mjs \
  skills/orchestration/tool-allowlist/scripts/fixtures/good.policy.json
```

Expected JSON output:

```json
{
  "permissions": {
    "defaultMode": "dontAsk",
    "allow": [
      "Bash(npm run test *)",
      "Bash(git diff *)",
      "Read(src/**)",
      "Edit(src/**)",
      "WebFetch(domain:docs.github.com)",
      "mcp__github__get_*"
    ],
    "ask": [
      "Bash(git commit *)"
    ],
    "deny": [
      "Read(.env)",
      "Read(.env.*)",
      "Read(~/.ssh/**)",
      "Read(*.pem)",
      "Bash(git push *)",
      "Bash(curl *)",
      "Edit(.env)",
      "Edit(.env.*)",
      "Edit(~/.ssh/**)",
      "Edit(*.pem)"
    ]
  }
}
```

## Verify Rejection of Unsafe Policies

```bash
node --test skills/orchestration/tool-allowlist/scripts/*.test.mjs
```

Expected: `41` tests pass (`0` failures), confirming `lint-policy.mjs` and `to-claude-settings.mjs` exit `1` on `default: "allow"`, wildcard runners, shadowed allows, blocklists, and unguarded SSH/credential reads.

# Reproducible Example: Offline Skill Ablation Audit

## Command

```bash
node skills/orchestration/skill-ablation-audit/scripts/audit-skill.mjs skills/orchestration/skill-ablation-audit --json
```

## Expected Output Summary
- `securityCritical`: `0` (passes static bidi-unicode, prompt-override, secret, and positional-placeholder checks)
- `turn0Tokens`: `<= 120` target (`<= 256` hard cap)
- `bodyLines`: `<= 500`
- `ablationStatus`: `not-yet-run` (or `passed` only when `receipts/ablation.receipt.json` has `treatmentPassRate > baselinePassRate` and `makerModel !== graderModel`)

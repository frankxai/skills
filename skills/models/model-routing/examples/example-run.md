# Reproducible Example: Cost-Aware Tiered Model Routing

## Input Workload
- Task A: Validate 200 JSON manifests against a schema (`deterministic/low`)
- Task B: Multi-file TypeScript PR security review (`balanced`)
- Task C: Irreversible production architecture & data migration design (`frontier`)

## Output Routing Plan

| Subtask | Assigned Tier | Mechanism | Escalation Rule |
|---|---|---|---|
| A — Schema lint | Deterministic script + low-cost tier | Run JSON Schema validator locally at zero API spend | Escalate to balanced tier only on ambiguous fixture generation |
| B — PR review | Balanced tier (`sonnet`) | Bounded context diff + explicit checklist | Escalate to frontier if cross-service trust boundaries conflict |
| C — Production architecture | Frontier tier (`opus`) | Deep trade-off synthesis + independent verification | Require human gate before irreversible migration |

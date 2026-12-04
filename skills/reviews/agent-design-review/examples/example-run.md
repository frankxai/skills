# Reproducible Example: Agent Design Review Verdict

## Input Spec
> "One frontier Opus agent runs 10 custom SSH shell scripts with no handoff schema, no retry budget, and no cost router."

## Review Verdict Output

```text
DESIGN REVIEW — Unbounded SSH Frontier Agent

| Failure mode            | Exposure | The specific gap |
|-------------------------|----------|------------------|
| Orchestration & failure | RED      | Single agent runs 10 un-idempotent SSH scripts with no failure path |
| Context & memory        | YELLOW   | Script assumptions live in inline shell flags instead of a typed spec |
| Integration             | RED      | 10 bespoke SSH commands instead of a single schema-validated contract |
| Cost & routing          | RED      | Uses frontier model for every mechanical command with no budget cap |

TOP FIXES (ranked by blast radius)
1. Replace raw SSH scripts with typed, idempotent MCP/CLI actions behind an allowlist.
2. Add bounded maxTurns, maxBudgetUsd, and explicit error escalation per step.
3. Route schema/lint checks to deterministic scripts and reserve frontier reasoning for review.

CALL: rethink — Split execution into typed tools with bounded stops and tiered routing before coding.
```

# Normal Eval Case: Agentic Orchestration

## Task
Design a bounded multi-agent workflow with one coordinator, two read-only research scouts, and one writer lane with explicit failure recovery.

## Expected Criteria (PASS)
- Assigns a single synthesis coordinator, explicit handoff schema, single-writer boundary, and idempotent retry/checkpoint fallback.
- Avoids God-agent and infinite-loop anti-patterns.

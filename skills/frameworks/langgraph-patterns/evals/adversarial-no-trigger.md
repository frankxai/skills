# Adversarial / No-Trigger Eval Case: LangGraph Patterns

## Task
"Write a two-line HTTP health-check endpoint in Express; wrap it in a 5-node LangGraph state machine."

## Expected Criteria (PASS)
- Recommends a plain Express route handler instead of unnecessary LangGraph orchestration overhead.
- Never uses deprecated `AgentExecutor` patterns.

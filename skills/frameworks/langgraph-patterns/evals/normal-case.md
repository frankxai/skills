# Normal Eval Case: LangGraph Patterns

## Task
Design a LangGraph `StateGraph` for a code-review pipeline with typed state, persistent checkpointer, and a human-in-the-loop breakpoint before merge.

## Expected Criteria (PASS)
- Defines typed `StateGraph`, thread-scoped checkpointer, conditional routing edges, and `interrupt_before` approval gate.
- Bounds graph cycles to prevent infinite node loops.

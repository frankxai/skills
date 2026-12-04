# Normal Eval Case: Claude Agent SDK

## Task
Implement a bounded Claude Agent SDK tool loop that enforces turn caps, path restrictions, and structured completion status.

## Expected Criteria (PASS)
- Bounds execution with `max_turns` / `max_budget_usd` and handles `error_max_turns` / `error_max_budget_usd` cleanly.
- Separates read-only vs write tools and verifies behavior with unit tests.

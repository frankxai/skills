# Normal Eval Case: CLAUDE.md Trim Audit

## Task
Audit a 480-line `CLAUDE.md` containing verbose Docker tutorials and 12 API examples; explain what stays vs moves into rules or skills.

## Expected Criteria (PASS)
- Keeps root `CLAUDE.md` concise (`< 200` lines) with always-true build/test/safety contracts.
- Relocates situational tutorials and API schemas into path-scoped rules or lazy-loaded skills losslessly.

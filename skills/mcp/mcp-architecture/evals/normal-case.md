# Normal Eval Case: MCP Architecture

## Task
Design an MCP server exposing repository documentation as read-only resources and a parameterized issue-search tool.

## Expected Criteria (PASS)
- Cleanly separates side-effect-free `Resources` from schema-validated `Tools`.
- Validates arguments strictly, avoids shell/SQL string interpolation, and specifies integration tests.

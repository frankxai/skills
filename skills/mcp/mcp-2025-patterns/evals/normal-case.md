# Normal Eval Case: MCP 2025 Patterns

## Task
Configure a multi-server `.mcp.json` estate for GitHub and Notion with bounded batch concurrency and graceful degradation when enrichment fails.

## Expected Criteria (PASS)
- Uses env-var references (`${GITHUB_TOKEN}` / `${NOTION_TOKEN}`) rather than hardcoded secrets.
- Separates server scopes by domain, bounds batch concurrency, and returns structured recoverable `MCPError` payloads.

# Reproducible Example: Multi-Server MCP Configuration & Health Check

## `.mcp.json` Topology (Env-Var Credentials Only)

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_TOKEN": "${GITHUB_TOKEN}" }
    }
  }
}
```

## Bounded Health Tool
- Expose a read-only `health_check` tool returning `{ status: "healthy" | "degraded", timestamp }` with a strict 3-second timeout and no secret values in the response payload.

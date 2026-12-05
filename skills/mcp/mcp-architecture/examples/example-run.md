# Reproducible Example: MCP Resource vs. Parameterized Tool Split

## Design Contract
- **Resource (read-only):** `docs://architecture/index` returns static markdown documentation without side effects.
- **Tool (schema-validated):** `query_records` accepts `{ limit: number (1..50), category: string }` validated with Zod/Pydantic and uses parameterized queries instead of interpolated SQL or shell commands.
- **Error shape:** Returns `{ isError: true, content: [{ type: "text", text: "Invalid category parameter" }] }` without stack traces.

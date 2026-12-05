# MCP 2025 Patterns — Performance, Error Handling & Testing Appendix

> Companion reference extracted from `skills/mcp/mcp-2025-patterns/SKILL.md` for progressive disclosure.

## Performance Patterns

### Connection Pooling & LRU Caching
```typescript
import { LRUCache } from "lru-cache";

const cache = new LRUCache({ max: 1000, ttl: 1000 * 60 * 5 });

server.addTool("get_user", async (params) => {
  const cacheKey = `user:${params.id}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  const user = await fetchUser(params.id);
  cache.set(cacheKey, user);
  return user;
});
```

### Bounded Batch Operations
```typescript
server.addTool("batch_create_issues", async (params) => {
  const results = await pMap(params.issues, (issue) => createIssue(issue), { concurrency: 5 });
  return {
    created: results.filter((r) => r.success).length,
    failed: results.filter((r) => !r.success).length,
    results,
  };
});
```

## Structured Errors & Graceful Degradation

```typescript
class MCPError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
  toResponse() {
    return {
      success: false,
      error: { code: this.code, message: this.message, details: this.details },
    };
  }
}
```

## Testing Patterns (Vitest / Integration)

```typescript
import { describe, it, expect, vi } from "vitest";

describe("create_issue tool", () => {
  it("validates required params", async () => {
    await expect(createIssueTool({ owner: "test" })).rejects.toThrow("Missing required: repo, title");
  });
});
```

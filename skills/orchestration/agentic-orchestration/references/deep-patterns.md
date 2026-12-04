# Agentic Orchestration — Recovery, Observability & Case Study Appendix

> Companion reference extracted from `skills/orchestration/agentic-orchestration/SKILL.md` for progressive disclosure.

## Error Handling & Recovery

### Retry with Exponential Backoff (Idempotent Steps Only)
```typescript
async function executeWithRetry(agent, task, maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await agent.execute(task);
    } catch (error) {
      if (attempt === maxRetries) throw error;
      await sleep(Math.pow(2, attempt) * 1000);
    }
  }
}
```

### Checkpoint & Resume
```typescript
interface Checkpoint {
  task_id: string;
  completed_steps: string[];
  current_step: string;
  state: unknown;
  timestamp: Date;
}
```

## Observability Patterns
- Emit structured JSON logs (`timestamp`, `agent`, `task_id`, `event`, `duration_ms`, `tokens_used`).
- Maintain an explicit decision audit trail (`decision`, `options_considered`, `rationale`, `reversible`).

## Weighted Synthesis Case Study
- Coordinator weights specialist inputs by domain relevance, surfaces conflicts explicitly, and requires independent verification before promotion.

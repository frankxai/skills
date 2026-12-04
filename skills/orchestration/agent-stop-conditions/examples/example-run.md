# Reproducible Example: Lint Stop Config & Verify Loop Detection

Run from the repository root (`Node 18+`, zero dependencies, no paid API calls):

```bash
node skills/orchestration/agent-stop-conditions/scripts/check-stop-config.mjs \
  skills/orchestration/agent-stop-conditions/scripts/stop-config.example.json
```

Expected output (exit `0`):

```text
ok, 0 warning(s)
```

## Example Input (`scripts/stop-config.example.json`)

```json
{
  "maxTurns": 30,
  "maxBudgetUsd": 5,
  "budgetCheck": "before-call",
  "perCallReserveUsd": 0.5,
  "wallClockSeconds": 1800,
  "retry": { "max": 2, "idempotentOnly": true, "idempotencyKey": true },
  "errorWindow": { "size": 10, "maxErrors": 3 },
  "loopDetection": { "window": 20, "maxRepeats": 3 },
  "onLimit": "escalate"
}
```

## Verify Both Directions (Positive + Negative Controls)

```bash
node --test skills/orchestration/agent-stop-conditions/tests/*.test.mjs
```

Expected: `49` tests pass (`0` failures), proving `check-stop-config.mjs` rejects `after-call` budgets, unkeyed write retries, cumulative error counters, and missing caps, and `detect-loop.mjs` flags repeated calls and 2-to-4-step cycles regardless of JSON key ordering.

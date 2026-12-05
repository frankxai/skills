# Reproducible Example: Weighted Coordinator Handoff Contract

## Scenario
- A coordinator decomposes a release check into two parallel read-only scouts (code review + security lint) and one single writer lane.

## Structured Handoff Packet

```json
{
  "task_id": "rel-check-01",
  "owner": "coordinator",
  "workers": [
    { "role": "code-scout", "mode": "read-only", "timeout_sec": 60 },
    { "role": "security-lint", "mode": "deterministic", "timeout_sec": 30 }
  ],
  "synthesis_gate": "Require both workers to return non-empty evidence before writer lane commits.",
  "fallback": "Halt and escalate if any worker times out or returns conflicting verdicts."
}
```

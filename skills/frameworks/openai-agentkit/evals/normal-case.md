# Normal Eval Case: OpenAI AgentKit

## Task
Design a triage + specialist billing handoff workflow in OpenAI Agents SDK with bounded turns and trace evaluation checks.

## Expected Criteria (PASS)
- Uses production Agents SDK (`Agent`, explicit `handoffs`, `Runner.run(..., max_turns=...)`), never legacy Swarm.
- Enforces human approval for refunds or destructive mutations and recommends held-out trace grading.

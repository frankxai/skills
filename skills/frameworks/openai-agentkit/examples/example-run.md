# Reproducible Example: OpenAI Agents SDK Triage Handoff

## Pattern

```python
from agents import Agent, Runner

billing_agent = Agent(
    name="BillingGuard",
    instructions="Answer billing questions using verified policy docs only; escalate refunds to human review.",
)

triage_agent = Agent(
    name="TriageRouter",
    instructions="Route billing inquiries to BillingGuard; handle docs queries directly.",
    handoffs=[billing_agent],
)

# Always pass max_turns when invoking Runner.run(triage_agent, user_input, max_turns=6)
```

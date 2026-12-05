# Reproducible Example: Bounded Claude Agent SDK Loop

## Pattern

```python
from anthropic import Anthropic

client = Anthropic()

def run_bounded_audit(prompt: str, max_turns: int = 6):
    messages = [{"role": "user", "content": prompt}]
    for turn in range(max_turns):
        response = client.messages.create(
            model="claude-sonnet-4-5",
            max_tokens=1024,
            tools=[{"name": "read_manifest", "description": "Read package.json", "input_schema": {"type": "object", "properties": {}}}],
            messages=messages,
        )
        if response.stop_reason != "tool_use":
            return {"status": "completed", "turns": turn + 1, "content": response.content}
        # Append tool result only from allowlisted read-only handlers
    return {"status": "error_max_turns", "turns": max_turns}
```

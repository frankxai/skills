# Claude Agent SDK — Deep Patterns & Reference Appendix

> Companion reference extracted from `skills/frameworks/claude-sdk/SKILL.md` to keep Turn-0 / activation context under 500 lines.

## Performance Optimization

### Parallel Tool Calls
```python
response = client.messages.create(
    model="claude-sonnet-4-5",
    tools=[weather_api, stock_api, news_api],
    messages=[{
        "role": "user",
        "content": "Give me weather, stock prices, and news for San Francisco"
    }]
)
```

### Prompt Caching Strategies
```python
response = client.messages.create(
    model="claude-sonnet-4-5",
    system=[{
        "type": "text",
        "text": large_system_prompt,
        "cache_control": {"type": "ephemeral"}
    }],
    messages=messages
)
```

## Testing & Evaluation

```python
def test_customer_lookup_tool():
    result = get_customer_orders("CUST123")
    assert result["customer_id"] == "CUST123"
    assert isinstance(result["orders"], list)
```

## Common Multi-Step Patterns

- **Multi-Step Research:** search -> fetch -> summarize -> synthesize.
- **Code Generation & Testing:** write code -> save file -> run tests -> fix errors -> retry (with bounded `max_turns`).
- **Data Pipeline:** read source -> transform -> load with idempotency keys.

## Integration & Monitoring

### With FastAPI
```python
from fastapi import FastAPI
from anthropic import Anthropic

app = FastAPI()
client = Anthropic()

@app.post("/agent/task")
async def run_agent_task(task: dict):
    response = client.messages.create(
        model="claude-sonnet-4-5",
        tools=load_tools_for_task(task),
        messages=[{"role": "user", "content": task["description"]}]
    )
    return {"result": response.content}
```

### Key Production Metrics
- Tool call success rate & average tool iterations per task
- Task completion rate & end-to-end latency
- Input/output/cache token usage per request & error rate

### Logging Best Practices
```python
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("claude-agent")

def run_agent_with_logging(task):
    logger.info(f"Starting task: {task}")
    response = client.messages.create(
        model="claude-sonnet-4-5",
        tools=tools,
        messages=[{"role": "user", "content": task}]
    )
    logger.info(f"Token usage: {response.usage}")
    return response
```

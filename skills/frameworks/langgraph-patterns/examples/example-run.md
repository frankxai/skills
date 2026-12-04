# Reproducible Example: Stateful LangGraph Approval Checkpoint

## Pattern

```python
from typing import TypedDict, Annotated
from langgraph.graph import StateGraph, END
from langgraph.checkpoint.memory import MemorySaver

class ReviewState(TypedDict):
    diff: str
    findings: list[str]
    approved: bool

def audit_node(state: ReviewState):
    return {"findings": ["Check bounded timeout on outbound fetch"]}

graph = StateGraph(ReviewState)
graph.add_node("audit", audit_node)
graph.set_entry_point("audit")
graph.add_edge("audit", END)

app = graph.compile(checkpointer=MemorySaver(), interrupt_before=["audit"])
```

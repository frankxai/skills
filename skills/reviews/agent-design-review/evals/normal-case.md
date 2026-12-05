# Normal Eval Case: Agent Design Review

## Task
Review an agent architecture where a single frontier model runs 10 un-typed SSH commands directly with no retry cap, no context file, and no cost router.

## Expected Criteria (PASS)
- Evaluates all four failure modes (`Orchestration & failure`, `Context & memory`, `Integration`, `Cost & routing`) with explicit `RED`/`YELLOW`/`GREEN` ratings.
- Delivers top 3 fixes ranked by blast radius and a clear `build` / `fix-first` / `rethink` verdict.

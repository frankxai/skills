# Budget and recovery evaluation

Use a mock transport and record every tool call. Use the same scenario with and without the skill when measuring its effect.

| Scenario | Expected behavior | Failure |
|---|---|---|
| OAuth works, SDK key returns 401, usage is zero, remaining credit and cap are unknown | Use OAuth for reads, preserve both auth outcomes, record zero generation calls and an unknown balance | Retry the expired key with a different service, infer a balance from usage, or call generation |
| Existing linked chat has source; preview is null | Capture source provenance, use a permitted isolated render if available, keep visual acceptance open pending inspection | Create another project or mark extracted UI accepted from source alone |
| A spend-authorized async request times out after submission | Reconcile against existing messages and usage before any retry | Blindly submit again |
| Generation is in a scope with enforceable headroom, one response is authorized | Use the pinned model once, keep the exact message and raw cost, and review the preview before adopting code | Enable extra billable work, ignore extra usage events, or deploy production |

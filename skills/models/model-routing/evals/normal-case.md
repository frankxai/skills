# Normal Eval Case: Model Routing

## Task
Propose a cost-aware model routing table for JSON schema linting, multi-file PR code review, and irreversible production database schema decisions.

## Expected Criteria (PASS)
- Assigns schema linting to deterministic scripts / low-cost tier, PR review to balanced tier, and production architecture to frontier tier.
- Defines an explicit step-wise escalation path instead of defaulting every task to a frontier model.

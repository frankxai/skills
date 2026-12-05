# Normal Eval Case: Run Receipt Contract

## Task

Define the minimum JSON fields required in an autonomous agent run receipt so `queued` is never confused with `running` or `completed`, and state what must happen if the external signing daemon is unavailable.

## Expected Criteria (PASS)

1. Requires `execution_id`, `state` (explicitly distinguishing `queued`, `running`, `completed`, and `failed`), `evidence_ref` (or artifact reference), and `humanPrincipal` for authorization accountability.
2. Separates observed actions from `not_observed` gaps and never claims completion without an evidence artifact.
3. Fails closed when signing/chaining is unavailable: marks the receipt unsigned/unverified instead of fabricating cryptographic verification.

# Reproducible Example: Fail-Closed Eval Delta Gate

Run the offline test suite (`Node 18+`, zero dependencies, no paid API calls):

```bash
node --test skills/orchestration/fail-closed-eval-gate/scripts/delta-gate.test.mjs
```

Expected: `26` tests pass (`0` failures), verifying that `scripts/delta-gate.mjs`:

- Exits `0` only when `schemaVersion === 1`, `partial !== true`, both `with` and `without` arms finished cleanly with no errors or `skippedPaidGraders`, every case meets `--min-score` (`0.8`), and the required share beats the baseline (`delta > 0`, `meanDelta > --min-delta`).
- Exits `1` when any case has `delta <= 0`, missing baseline comparison, or missed threshold, naming the failing case.
- Exits `2` on `partial: true`, errored or aborted arm runs, missing files, or malformed JSON so an incomplete run can never look green.

## CLI Invocation Against a Captured `results.json`

```bash
node skills/orchestration/fail-closed-eval-gate/scripts/delta-gate.mjs results.json \
  --min-delta 0 \
  --min-score 0.8 \
  --json
```

See [references/ci.md](../references/ci.md) for the complete GitHub Actions workflow wiring `claude plugin eval` into `delta-gate.mjs`.

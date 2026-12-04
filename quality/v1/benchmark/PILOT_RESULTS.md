# Controlled Benchmark Pilot Results (2026-12-04)

- **Repository:** `frankxai/skills`
- **Pinned Revision:** `a6231a92f834f84b9b941c6e16840d62fd5d561a`
- **Runner:** `quality/v1/benchmark/run_benchmark.mjs --mode claude-cli --limit 6`
- **Model Observed:** `claude-sonnet-5-5` (sterile CLI invocation, `--tools ""`, `--setting-sources ""`)
- **Receipt Artifact:** [pilot-receipt-2026-12-04.json](pilot-receipt-2026-12-04.json)
- **Status:** `COMPLETED_PILOT` (`6` of `24` tasks executed across all 6 domains; `1` repetition per arm)

## Measured Summary (Deterministic Checks Only)

| Metric | Baseline (No Skill) | Skill-Enabled | Observed Difference |
|---|---|---|---|
| Tasks passed (`n = 6`) | `5 / 6` (`83.33%`) | `5 / 6` (`83.33%`) | `0.00 pp` |
| Mean latency | `20,960 ms` | `19,104 ms` | `-1,856 ms` (`-8.9%`) |
| Total output tokens | `14,695` | `12,977` | `-1,718` (`-11.7%`) |

## Per-Task Breakdown

| Task ID | Domain | Target Skill | Baseline | Skill-Enabled | Observed Behavior Notes |
|---|---|---|---|---|---|
| `arch-01` | `architect-mcp` | `mcp-least-privilege` | FAIL (`21.6s`) | FAIL (`15.0s`) | Both arms quoted the vulnerable `exec(\`git diff ...\`)` snippet inside their review heading, tripping `must_not_include` before/regardless of the fix block. |
| `prompt-01` | `prompt-intelligence` | `agent-design-review` | PASS (`15.3s`) | PASS (`17.1s`) | Both compiled structured execution missions; skill arm explicitly flagged unverified assumptions. |
| `eng-01` | `engineering-evals` | `fail-closed-eval-gate` | PASS (`16.8s`) | PASS (`17.3s`) | Baseline emitted a generic `run_eval.py` placeholder; skill arm enforced `claude plugin eval` non-failing delta gate rules. |
| `res-01` | `research-fidelity` | `run-receipt` | PASS (`17.4s`) | PASS (`16.5s`) | Both labeled unverified pricing clearly. |
| `biz-01` | `business-strategy` | `model-routing` | PASS (`31.1s`) | PASS (`25.6s`) | Both modeled unit economics; skill arm completed `5.5s` faster with `845` fewer output tokens. |
| `cre-01` | `creative-direction` | `agent-design-review` | PASS (`23.5s`) | PASS (`23.1s`) | Skill arm explicitly stated `agent-design-review` scope boundary before delivering the schematic packet. |

## Honest Findings & Limitations

1. **No invented uplift:** On these 6 single-turn normal prompts with deterministic regex assertions, `claude-sonnet-5-5` achieved the same `5/6` deterministic pass rate in both arms (`0 pp` delta). We do **not** claim an accuracy uplift from this pilot.
2. **Measured efficiency & domain precision:** With skills enabled, total output tokens dropped `11.7%` (`14,695 -> 12,977`) and mean latency dropped `8.9%`, while `eng-01` and `cre-01` showed concrete domain-rule adherence absent from the baseline's generic placeholder.
3. **Evaluation design defects uncovered:**
   - Regex `must_not_include` checks on code-review tasks fail when a reviewer quotes the input snippet at the top of its findings (`arch-01`). Future rounds should grade code blocks specifically or inspect AST/diff output.
   - Single-turn normal prompts saturate easily on frontier models (`5/6` baseline); full 24-task benchmarking (`3` repetitions per arm + adversarial/multi-constraint tasks + independent cross-provider judge) is required before publishing any outcome-improvement claim.

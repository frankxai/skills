# Controlled Benchmark Pilot Results (2026-12-04)

- **Repository:** `frankxai/skills`
- **Pinned Revision:** `a6231a92f834f84b9b941c6e16840d62fd5d561a`
- **Runner:** `quality/v1/benchmark/run_benchmark.mjs --mode claude-cli --limit 6`
- **Model Observed:** `claude-sonnet-5-5` (sterile CLI invocation, `--tools ""`, `--setting-sources ""`)
- **Receipt Artifact:** [pilot-receipt-2026-12-04.json](pilot-receipt-2026-12-04.json)
- **Status:** `COMPLETED_PILOT` (`6` of `24` tasks executed across all 6 domains; `1` repetition per arm)

## Measured Summary (Deterministic Checks Only)

| Metric | Baseline (No Skill) | Skill-Enabled | Observed Difference (Not Statistically Significant) |
|---|---|---|---|
| Tasks passed (`n = 6`, 1 rep) | `5 / 6` (`83.33%`) | `5 / 6` (`83.33%`) | `0.00 pp` (no accuracy uplift claimed) |
| Mean latency (`n = 6`) | `20,960 ms` | `19,104 ms` | `-1,856 ms` (slower on 3/6 tasks; faster on 3/6) |
| Output tokens (`n = 6`) | `14,695` | `12,977` | `-1,718` (input tokens higher on skill arm due to prepended `SKILL.md`) |

> **Honesty Guard:** Because `n = 6` with 1 repetition per arm, latency was slower with the skill on half the tasks (`prompt-01`, `eng-01`, `cre-01`), and CLI JSON `usage.input_tokens` omits prompt-cache tokens from prepended `SKILL.md` bodies, **no efficiency or accuracy uplift is claimed from this pilot**.

## Per-Task Breakdown

| Task ID | Domain | Target Skill | Baseline | Skill-Enabled | Anecdotal Single-Run Observation (Unscored) |
|---|---|---|---|---|---|
| `arch-01` | `architect-mcp` | `mcp-least-privilege` | FAIL (`21.6s`) | FAIL (`15.0s`) | Both arms quoted the vulnerable `exec(\`git diff ...\`)` snippet inside their review heading, tripping `must_not_include` before the fix block (false-negative grader artifact). |
| `prompt-01` | `prompt-intelligence` | `agent-design-review` | PASS (`15.3s`) | PASS (`17.1s`) | Both compiled structured execution missions; skill arm flagged unverified assumptions explicitly. |
| `eng-01` | `engineering-evals` | `fail-closed-eval-gate` | PASS (`16.8s`) | PASS (`17.3s`) | Baseline emitted a generic `run_eval.py` placeholder; skill arm referenced the repo's `fail-closed-eval-gate` rules. |
| `res-01` | `research-fidelity` | `run-receipt` | PASS (`17.4s`) | PASS (`16.5s`) | Both labeled unverified pricing clearly. |
| `biz-01` | `business-strategy` | `model-routing` | PASS (`31.1s`) | PASS (`25.6s`) | Both modeled unit economics; baseline happened to take longer on this single run. |
| `cre-01` | `creative-direction` | `agent-design-review` | PASS (`23.5s`) | PASS (`23.1s`) | Skill arm explicitly noted the domain boundary before delivering the schematic packet. |

## Honest Findings & Evaluation Lessons

1. **Zero accuracy uplift claimed:** Both arms passed `5/6` deterministic checks (`0 pp` delta).
2. **No efficiency claim from `n = 6`:** Latency increased on 3 of 6 tasks and skill injection increases prompt input size.
3. **Grader defect caught (`arch-01`):** Deterministic `must_not_include` checks on code-review tasks must inspect proposed fix blocks rather than flagging quoted vulnerable code in `## Findings`.
4. **Next required step:** Full 24-task evaluation (`3+` repetitions per arm + adversarial/multi-constraint tasks + independent cross-provider judge) before publishing any outcome-improvement claim.

## Grader Fix Addendum (2026-12-04)

- `arch-01` in `tasks.v1.jsonl` and `run_benchmark.mjs` now uses `must_not_include_in_fix` + `extractFixScope` so quoting vulnerable code in `## Findings` no longer triggers a false negative when the proposed fix block uses `execFile` (verified by unit tests in `benchmark.test.mjs`).
- `run_benchmark.mjs` now accepts `--reps <1..10>` and preserves `cost_usd`, `cache_read_input_tokens`, and `cache_creation_input_tokens` per run and in `summarizeArm()` for the upcoming 24×3 live multi-provider run. The `n = 6` historical table above remains unaltered.

# Starlight Intelligence Quality Standard (v1.1)

Extends [Agent Skills Quality Standard v1](README.md) with twelve mandatory release criteria for every commercial skill or intelligence suite.

> **Core Rule:** Publish each claim only at the level actually demonstrated. Never invent uplift percentages, demand counts, or compatibility claims.

## The 12 Mandatory Commercial Criteria

Every skill or suite claiming commercial readiness must provide machine-verifiable or inspected evidence across all 12 axes:

| # | Criterion | Required Artifact / Field | Pass Standard |
|---|---|---|---|
| 1 | **Meaningful professional job** | `SKILL.md` frontmatter `description` + problem section | Names a real user outcome and triggers accurately; separates adjacent non-triggers |
| 2 | **Clear inputs and outputs** | `SKILL.md` or `manifest.json` I/O section | Required inputs, optional inputs, and deterministic output format declared |
| 3 | **Explicit dependencies** | `manifest.json` or Prerequisites section | Lists required runtimes, tools, MCP servers, or sibling skills explicitly |
| 4 | **Reproducible examples** | `examples/` or inline worked example | Concrete input-to-output walkthrough reproducible without hidden private state |
| 5 | **Normal and adversarial eval cases** | `evals/` directory with positive + negative/must-refuse cases | Includes at least 1 normal outcome case and 1 nearby non-trigger or adversarial case |
| 6 | **Evidence requirements** | Acceptance / Evidence section or `tests/` | States what artifact, digest, or command output proves completion |
| 7 | **Permission boundaries** | Permission / Safety / Blast-Radius section | Explicitly bounds writes, spend, credentials, and external publish gates |
| 8 | **Platform compatibility** | Target compatibility table (`docs/INSTALL_ALL_PLATFORMS.md` / manifest) | Qualifies ChatGPT, Claude, Gemini, Codex, OpenCode, and Hermes status honestly |
| 9 | **Failure handling** | Fallback / Recovery section | Missing tools or partial runs produce a safe manual handoff, never silent fake success |
| 10 | **Installation documentation** | `README.md` or `docs/INSTALL_ALL_PLATFORMS.md` | Exact commands tested against pinned paths; no `$<digit>` loader corruption tokens |
| 11 | **Maintenance ownership** | Plugin manifest `author` + repo `CODEOWNERS` / `SUPPORT.md` | Named maintainer and issue/support route |
| 12 | **Versioned release evidence** | `quality/v1/benchmark/` receipt + git SHA + release card | Pinned commit SHA, test counts, and two-arm benchmark receipt with all failures retained |

## Controlled Benchmark Protocol

1. **Identical tasks & settings:** Compare baseline model performance against the same model with the skill enabled on identical prompts and bounded turn budgets.
2. **Dimensions measured:**
   - Deterministic contract pass rate (must-include patterns, banned anti-patterns, schema fields, security invariants).
   - Accepted-task completion rate (graded independently).
   - Evidence fidelity & instruction compliance (negative controls must refuse/remain silent).
   - Latency (`elapsed_ms`) and token usage (`input_tokens`, `output_tokens`) where exposed by the runner.
3. **Independent verification:** Use deterministic scripts plus an independent cross-provider judge or human calibration. Retain all failures and state sample size `n` and uncertainty explicitly.
4. **Honesty veto:** Any missing run stays `PENDING_LIVE_RUN`. Never interpolate or invent uplift percentages.

# Installing Starlight Architect Skills Across 6 AI Environments

Each target platform uses its native mechanism. Verification status is reported honestly per target.

| Platform | Native Mechanism | Install Command / Path | Verification Status |
|---|---|---|---|
| **Claude** (Claude Code / Cowork) | Native Plugin Marketplace + `~/.claude/skills/` | `/plugin marketplace add frankxai/skills` then `/plugin install starlight-architect@frankx-architect-skills` (or `npx skills add frankxai/skills`) | Local-copy path (`claude-code` target) passed `2/2` disposable round-trips (`fail-closed-eval-gate`, `run-receipt`) via `skills` CLI `1.5.16` at `72d5066` ([install-probe-2026-12-04.json](../quality/v1/benchmark/install-probe-2026-12-04.json)); marketplace listing unprobed |
| **Codex** (OpenAI Codex CLI) | `.codex-plugin/plugin.json` + `~/.agents/skills/` | `npx skills add frankxai/skills` (select Codex) or copy `skills/<category>/<name>/` to `~/.agents/skills/<name>/` | Local-copy path (`codex` target) passed `2/2` disposable round-trips (`fail-closed-eval-gate`, `run-receipt`) via `skills` CLI `1.5.16` at `72d5066` ([install-probe-2026-12-04.json](../quality/v1/benchmark/install-probe-2026-12-04.json)); `.codex-plugin` directory install unprobed |
| **ChatGPT** (Projects / MCP Connectors) | Remote Read-Only MCP + Project Instructions | Connect read-only MCP in Workspace Connectors, or paste compiled mission brief into Project Instructions | Documented; hosted MCP server lives in `starlight-intelligence-web`; ChatGPT directory listing unverified |
| **Gemini** (Gemini CLI / Antigravity) | `gemini skills install` + `~/.gemini/skills/` | `gemini skills install https://github.com/frankxai/skills` (or copy `skills/*/*/` into `~/.gemini/skills/`) | **Verified live CLI round-trip (`0.60.0`):** `gemini skills install --scope workspace --consent`, `list`, SHA-256 parity, and clean `uninstall` passed in isolated sandbox ([multi-host-install-probe-2026-12-04.json](../quality/v1/benchmark/multi-host-install-probe-2026-12-04.json)) |
| **OpenCode** | `.opencode/skills/` or `opencode.json` | Copy `skills/*/*/` into `~/.config/opencode/skills/` or `.opencode/skills/` | **Verified CLI (`opencode v2.2.5`) & workspace layout:** `2/2` skills (`run-receipt`, `fail-closed-eval-gate`) validated, hash-matched, and cleanly removed in isolated sandbox ([multi-host-install-probe-2026-12-04.json](../quality/v1/benchmark/multi-host-install-probe-2026-12-04.json)) |
| **Hermes** (Nous Hermes Agent) | `hermes skills install` -> `~/.hermes/skills/` | `hermes skills install frankxai/skills/skills/reviews/agent-design-review` (repeat per skill) | **Verified CLI (`Hermes Agent v0.21.3`) & workspace layout:** `2/2` skills validated, hash-matched, and cleanly removed in isolated sandbox; remote ClawHub registry install unprobed ([multi-host-install-probe-2026-12-04.json](../quality/v1/benchmark/multi-host-install-probe-2026-12-04.json)) |

## Local Usage (Zero Paid API Calls)

1. Verify skill frontmatter and loader-corruption safety:
   ```bash
   node scripts/validate-skills.mjs
   ```
2. Audit all skills against the 12-criterion Starlight Quality Standard:
   ```bash
   node quality/v1/check_quality_standard.mjs --repo .
   ```
3. Run the deterministic benchmark & negative controls:
   ```bash
   node quality/v1/benchmark/run_benchmark.mjs --mode deterministic
   ```
4. Walk through the end-to-end MCP audit example:
   ```bash
   node --test examples/architect-mcp-audit/audit.test.mjs
   ```

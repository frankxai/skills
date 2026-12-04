# AI Skills for AI Architects

[![skills.sh](https://skills.sh/b/frankxai/skills)](https://www.skills.sh/frankxai/skills)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Agent skills for people accountable for AI systems in production — straight from my working `~/.claude` directory. MCP, orchestration, model routing, and context engineering, bundled as one architect's toolkit.

```sh
npx skills add frankxai/skills
```

Claude Code plugin install, inside a session:

```sh
/plugin marketplace add frankxai/skills
/plugin install starlight-architect@frankx-architect-skills
```

One command, ~30 seconds. Works with Claude Code, Cursor, Gemini CLI, Windsurf, and Codex — any harness that reads `SKILL.md`.

## The four ways enterprise AI agent initiatives die

I design AI systems for enterprises by day and run a multi-agent creator stack at night. Both worlds fail the same four ways:

**1. The demo that never ships.** One impressive agent, zero orchestration architecture. Nobody decided how work decomposes, who hands off to whom, or what happens when a step fails — so it never survives contact with production. → [`skills/orchestration/`](skills/orchestration)

**2. The agent that forgets the rules.** Behavior lives in tribal knowledge instead of engineered context. Memory files bloat until the agent obeys none of them. → [`skills/context/`](skills/context)

**3. Integration spaghetti.** Every tool bolted on differently: N agents × M tools = N×M custom integrations. MCP exists so this stops. → [`skills/mcp/`](skills/mcp)

**4. The invoice that kills the roadmap.** One frontier model for everything, including tasks a small model does for a fraction of the cost. Routing is an architecture decision, not a settings toggle. → [`skills/models/`](skills/models)

The skills here are the distilled countermeasures: small, composable, model-agnostic.

**Start here:** [`agent-design-review`](skills/reviews/agent-design-review/SKILL.md) — a user-invoked skill that grills your agent-system design against all four failure modes and hands back a build / fix-first / rethink verdict. Run it before you write code, not after production teaches you the same lesson.

## Install

Install all skills. Inside a coding agent the CLI installs them non-interactively; in a plain terminal it prompts you to pick:

```sh
npx skills add frankxai/skills
```

Manual, air-gapped, or Windows without the CLI: clone this repo and copy any `skills/<category>/<name>/` folder into `~/.claude/skills/<name>/`.

For Codex, use the same `npx skills add frankxai/skills` command and select Codex when prompted. Codex's `plugin` command uses a separate marketplace flow; this repository is a skills pack.

## Join the community

- [Ask a question or share a working example](https://github.com/frankxai/claude-skills-library/discussions) in the shared skills discussion space. Include the skill name, agent, and what you tried; remove secrets and private data first.
- [Report a bug or request a skill](https://github.com/frankxai/skills/issues/new/choose) in this repository so the change stays close to its owner.
- [Contribute a fix or a skill](CONTRIBUTING.md) through a pull request. Reproducible examples and clear boundaries help us review it.
- [Report a vulnerability privately](SECURITY.md). Please keep exploit details out of public issues and discussions.

Our [code of conduct](CODE_OF_CONDUCT.md) applies across these spaces. [Support routes](SUPPORT.md) explain where to go for each kind of request.

## Catalog

Two kinds of skills. **User-invoked** ones you run deliberately — a review, a session you start. **Model-invoked** ones fire on their own when the work matches their description.

| Skill | Category | Invocation | Fires when |
|---|---|---|---|
| [v0-design](skills/tools/v0-design/SKILL.md) | tools | model-invoked | prototyping or recovering a product interface with Vercel v0 under an explicit budget |
| [agent-design-review](skills/reviews/agent-design-review/SKILL.md) | reviews | **user-invoked** | you ask to grill / pressure-test an agent design before building |
| [claude-md](skills/context/claude-md/SKILL.md) | context | model-invoked | writing or auditing CLAUDE.md / AGENTS.md memory files |
| [agentic-orchestration](skills/orchestration/agentic-orchestration/SKILL.md) | orchestration | model-invoked | coordinating multiple agents: decomposition, handoffs, recovery |
| [fail-closed-eval-gate](skills/orchestration/fail-closed-eval-gate/SKILL.md) | orchestration | model-invoked | an agent change is ready to merge — do not proceed without a named eval that can fail |
| [tool-allowlist](skills/orchestration/tool-allowlist/SKILL.md) | orchestration | model-invoked | designing agent tool policies — default-deny, allowlist-only access |
| [run-receipt](skills/orchestration/run-receipt/SKILL.md) | orchestration | model-invoked | an agent run completes — no receipt means it did not happen |
| [agent-stop-conditions](skills/orchestration/agent-stop-conditions/SKILL.md) | orchestration | model-invoked | designing agents — encode when to stop and escalate before the agent runs |
| [model-routing](skills/models/model-routing/SKILL.md) | models | model-invoked | choosing models to balance capability against cost |
| [mcp-architecture](skills/mcp/mcp-architecture/SKILL.md) | mcp | model-invoked | designing an MCP server from scratch |
| [mcp-2025-patterns](skills/mcp/mcp-2025-patterns/SKILL.md) | mcp | model-invoked | current-generation MCP questions: security, multi-server, transports |
| [mcp-least-privilege](skills/mcp/mcp-least-privilege/SKILL.md) | mcp | model-invoked | auditing MCP server security — least-privilege per tool, scoped credentials |
| [claude-sdk](skills/frameworks/claude-sdk/SKILL.md) | frameworks | model-invoked | building agents on the Claude Agent SDK |
| [langgraph-patterns](skills/frameworks/langgraph-patterns/SKILL.md) | frameworks | model-invoked | graph-based agent workflows in LangGraph |
| [openai-agentkit](skills/frameworks/openai-agentkit/SKILL.md) | frameworks | model-invoked | multi-agent systems on the OpenAI Agents SDK / AgentKit |
| [defuddle](skills/tools/defuddle/SKILL.md) | tools | model-invoked | reading a web page as clean markdown instead of raw HTML |

More user-invoked reviews are coming — one a week. The model-invoked disciplines fire quietly; the reviews are the ones you'll reach for by name.

## How these are built

- One skill = one folder = one `SKILL.md`. The frontmatter `name` matches the folder; the `description` is the trigger surface — it tells the model when to fire, not what the file contains.
- Memory files stay under 200 lines; anything situational moves into a skill. That rule is itself a skill: [claude-md](skills/context/claude-md/SKILL.md).
- CI validates every skill on every push: frontmatter schema, no personal paths, no secrets. See [scripts/validate-skills.mjs](scripts/validate-skills.mjs).
- No vendor lock-in. Skills reference public CLIs and open protocols. If a skill ever needs a paid service, its first section says so.

## Related lanes

- [frankxai/creator-skills](https://github.com/frankxai/creator-skills) — the creator lane: video-generation routing, Higgsfield, HyperFrames, Suno, brand systems.
- [agentic-creator-os](https://github.com/frankxai/agentic-creator-os) — the full operating system these skills ship inside.
- [ai-architect-academy](https://github.com/frankxai/ai-architect-academy) — the curriculum lane: the mental models behind these skills.
- [claude-skills-library](https://github.com/frankxai/claude-skills-library) — the full 100+ skill catalog these are curated from.

## Newsletter

One skill promoted from my private `~/.claude` set every week, with a note on the problem it solves. [Subscribe →](https://www.frankx.ai/newsletter?utm_source=github&utm_medium=readme&utm_campaign=skills)

## License

MIT — see [LICENSE](LICENSE).

Maintainers can verify a skill's installed bytes and removal behavior using the [Agent Skills Quality Standard and disposable installer probe](quality/v1/README.md).

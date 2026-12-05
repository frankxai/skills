---
name: living-architecture-studio
description: Compile canonical Living Architecture v1 JSON specifications into deterministic orthogonal SVG diagrams, Mermaid flowcharts, security-boundary audits, and sanitized static n8n workflow previews for role hubs, guides, and Queen Mission Control.
---

# Living Architecture Studio & Safe n8n Workflow Inspector

Use this skill whenever an engineering team, architect, or Queen Mission Control surface needs interactive, accessible, verifiable AI system architecture diagrams or safe n8n workflow previews without committing binary screenshots or leaking inline secrets.

## Trigger Boundaries

- **Activate when**: Defining `starlight.living_architecture.v1` JSON specifications, embedding deterministic SVG/Mermaid diagrams into guides or dashboards, inspecting n8n JSON templates safely, or compiling Cloudflare R2 visual revision manifests.
- **Do NOT activate when**: Mutating live production workflows or executing autonomous paid spend (always enforce `executionState: "non-executable-static-preview"` and `spendExecution: false`).

## Canonical Contract (`starlight.living_architecture.v1`)

1. **Trust Lanes (`lanes`)**: Order lanes `0..N` across explicit trust zones (`human-edge`, `harness-control`, `model-inference`, `memory-data`, `external-boundary`).
2. **Component Nodes (`nodes`)**: Every node declares `id`, `laneId`, `row`, `family`, `label`, `provider`, `protocol`, `authBoundary`, `failureFallback`, and boolean `humanGate`.
3. **Trust-Crossing Edges (`edges`)**: Any edge with `trustCrossing: true` MUST target a node with non-empty `authBoundary` and `failureFallback`.
4. **Human Approval Gates (`humanApprovalGates`)**: At least one node (`humanGate: true`) and one explicit gate record must enforce human approval before spend, credentials, pricing, or external sends.
5. **Fail-Closed n8n Workflow Inspection**: Strip runtime execution paths, reject inline API tokens (`sk-`, `ghp_`, `AKIA`, `Bearer ...`) and private internal URLs (`localhost`, `127.0.0.1`, RFC1918), and extract required environment variables + human checkpoints into a copyable static checklist.

## Zero-Dependency Quick Start

Copy or run the bundled `examples/living-architecture-starter` package in any clean Node 22+ environment with zero npm installs:

```bash
node --test
node src/cli.mjs --blueprint forward-deployed-engineering --out dist
```

## Outputs Emitted

- Deterministic `<svg>` diagram (`viewBox`, orthogonal dashed trust-boundary connectors, accessible ARIA labels)
- Portable `flowchart LR` Mermaid definition
- Security boundary & trust-crossing audit summary (`pass`, `trustCrossingCount`, `humanGateCount`, `findings`)
- Sanitized `visual-preview-only` n8n topology JSON + credentials/env/human-checkpoint checklists

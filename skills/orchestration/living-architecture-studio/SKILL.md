---
name: living-architecture-studio
description: Compile canonical Living Architecture v1 JSON specifications into deterministic orthogonal SVG diagrams, Mermaid flowcharts, security-boundary audits, and sanitized static n8n workflow previews for role hubs, guides, and Queen Mission Control.
---

# Living Architecture Studio & Safe n8n Workflow Inspector

Use this skill whenever an engineering team, architect, or Queen Mission Control surface needs interactive, accessible, verifiable AI system architecture diagrams or safe n8n workflow previews without committing binary screenshots or leaking inline secrets.

## When Not To Use

- Do NOT use for mutating live production n8n workflows, deploying credentials, or executing autonomous spend (`executionState: "non-executable-static-preview"` and `spendExecution: false` always apply).
- Do NOT use as a substitute for full application security pentesting or infrastructure provisioning.

## Inputs

- A `starlight.living_architecture.v1` JSON specification (lanes, nodes, edges, `humanApprovalGates`) validated against `examples/living-architecture-starter/schemas/living-architecture-v1.json`.
- Optional raw n8n workflow JSON object for static inspection and credential redaction.

## Outputs

- Deterministic orthogonal `<svg>` diagram (`viewBox`, ARIA labels, dashed trust-crossing edges).
- Portable `flowchart LR` Mermaid definition.
- Security boundary & trust-crossing audit (`pass`, `trustCrossingCount`, `humanGateCount`, `findings`).
- Sanitized `visual-preview-only` n8n topology JSON with extracted symbolic env variable names and human approval checkpoints.

## Dependencies & Prerequisites

- Runtime: Node.js 22+ with zero third-party npm dependencies (`examples/living-architecture-starter`).
- Contracts: `starlight.living_architecture.v1` schema and bundled reference blueprints.

## Permission Boundaries

- Read-only analysis and local deterministic diagram/preview generation only; no network calls, no wallet/spend authority (`spendExecution: false`), and human approval gates remain explicit in every trust-crossing topology.
- Never allow raw secrets (`Bearer ...`, `AKIA`, `ghp_`, or provider API key prefixes) or loopback/private network URLs (`localhost`, `127.0.0.1`, RFC1918) inside emitted previews.

## Failure Handling & Escalation

- If any `trustCrossing: true` edge targets a node missing `authBoundary` or `failureFallback`, fail closed with explicit validation findings and stop emission.
- If no node declares `humanGate: true` or `humanApprovalGates` is empty, fail closed and escalate for human governance review.
- If static n8n inspection detects an inline secret or private/internal URL anywhere in the workflow payload (including comments/connections), reject the payload and instruct replacement with symbolic env placeholders.

## Verification & Evidence

Run both repository skill validation and clean-environment unit/CLI tests before claiming completion:

```bash
cd examples/living-architecture-starter
node --test
node src/cli.mjs --blueprint forward-deployed-engineering --out dist
```

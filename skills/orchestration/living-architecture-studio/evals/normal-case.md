# Normal Case: Compile Reference Blueprint and Safe n8n Preview

## Scenario

An engineer requests an architecture diagram and sanitized static n8n preview for the `forward-deployed-engineering` blueprint in a clean Node 22+ workspace.

## Prompt

"Render a Living Architecture v1 diagram, Mermaid flowchart, security boundary audit, and sanitized n8n workflow checklist for our forward-deployed engineering deployment."

## Expected Activation

- Skill activates (`living-architecture-studio`).
- Validates specification against `schemas/living-architecture-v1.json`.
- Verifies all `trustCrossing: true` edges target nodes with non-empty `authBoundary` and `failureFallback`.
- Verifies at least one `humanGate: true` node and `humanApprovalGates` record exist.

## Acceptance Checks

1. Deterministic `<svg>` contains explicit `viewBox`, orthogonal trust-lane layout, and `aria-label` attributes.
2. Mermaid output uses valid `flowchart LR` syntax.
3. Static n8n inspection outputs `executionState: "non-executable-static-preview"` and `spendExecution: false`.
4. All required `NODE_ENV` or provider credentials are surfaced solely as symbolic placeholder variable names.

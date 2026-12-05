# Example Run: Clean-Environment Living Architecture Starter

Run inside `examples/living-architecture-starter` with Node.js 22+ and zero third-party npm packages:

```bash
cd examples/living-architecture-starter
node --test
node src/cli.mjs --blueprint forward-deployed-engineering --out dist
```

## Expected Outputs in `dist/`

- `forward-deployed-engineering.svg` — Orthogonal trust-lane SVG diagram with accessible ARIA labels.
- `forward-deployed-engineering.mmd` — `flowchart LR` Mermaid graph preserving trust-crossing annotations.
- `forward-deployed-engineering.audit.json` — JSON verification report showing `pass: true`, `trustCrossingCount`, and `humanGateCount`.
- `forward-deployed-engineering.n8n-preview.json` — Sanitized `visual-preview-only` n8n topology plus extracted symbolic env vars and human approval checkpoints.

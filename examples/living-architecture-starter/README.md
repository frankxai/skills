# @frankxai/living-architecture-starter

Zero-dependency portable starter package for compiling `starlight.living_architecture.v1` specifications into deterministic SVG diagrams, Mermaid flowcharts, and fail-closed `n8n` static inspection reports.

- **License:** MIT ([LICENSE](./LICENSE))
- **Runtime:** Node.js >= 22 (zero `npm install` dependencies required)
- **Schema:** [schemas/living-architecture-v1.json](./schemas/living-architecture-v1.json)

## Quick Start

1. Download or copy the `examples/living-architecture-starter` folder anywhere on disk.
2. Run the zero-dependency test suite:

```bash
node --test
```

3. Compile any bundled blueprint to `.svg` + `.mmd`:

```bash
node src/cli.mjs --blueprint forward-deployed-engineering --out dist
node src/cli.mjs --blueprint ai-native-company --out dist
node src/cli.mjs --blueprint cloudflare-r2-visual-pipeline-previews --out dist
```

4. Optionally audit an exported `n8n` workflow JSON fail-closed (blocks inline tokens & private hosts):

```bash
node src/cli.mjs --blueprint ai-native-company --out dist --n8n path/to/workflow.json
```

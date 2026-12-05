#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportArchitectureMermaid, renderArchitectureSvg, validateLivingSpec } from './renderer.mjs';
import { inspectN8nWorkflow } from './n8n-inspector.mjs';

const args = process.argv.slice(2);
function getArg(flag, fallback) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
}

const blueprintId = getArg('--blueprint', 'forward-deployed-engineering');
const outDir = getArg('--out', 'dist');
const n8nPath = getArg('--n8n', '');

const root = join(import.meta.dirname, '..');
const blueprints = JSON.parse(readFileSync(join(root, 'blueprints', 'reference-blueprints.json'), 'utf8'));
const spec = blueprints.find((b) => b.id === blueprintId) || blueprints[0];

const audit = validateLivingSpec(spec);
const svg = renderArchitectureSvg(spec);
const mermaid = exportArchitectureMermaid(spec);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${spec.slug}.svg`), svg, 'utf8');
writeFileSync(join(outDir, `${spec.slug}.mmd`), mermaid, 'utf8');

const summary = {
  blueprint: spec.id,
  audit,
  files: [`${spec.slug}.svg`, `${spec.slug}.mmd`],
};

if (n8nPath) {
  const rawWorkflow = JSON.parse(readFileSync(n8nPath, 'utf8'));
  const inspection = inspectN8nWorkflow(rawWorkflow);
  writeFileSync(join(outDir, `${spec.slug}.n8n-audit.json`), JSON.stringify(inspection, null, 2), 'utf8');
  summary.n8n = inspection;
}

console.log(JSON.stringify(summary, null, 2));

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { exportArchitectureMermaid, renderArchitectureSvg, validateLivingSpec } from '../src/renderer.mjs';
import { inspectN8nWorkflow } from '../src/n8n-inspector.mjs';

const ROOT = join(import.meta.dirname, '..');
const BLUEPRINTS = JSON.parse(readFileSync(join(ROOT, 'blueprints', 'reference-blueprints.json'), 'utf8'));

describe('@frankxai/living-architecture-starter', () => {
  test('all bundled reference blueprints validate and compile deterministically to SVG and Mermaid', () => {
    assert.equal(BLUEPRINTS.length, 3);
    for (const spec of BLUEPRINTS) {
      const audit = validateLivingSpec(spec);
      assert.equal(audit.pass, true, `${spec.id} findings: ${audit.findings.join('; ')}`);
      const svg1 = renderArchitectureSvg(spec);
      const svg2 = renderArchitectureSvg(spec);
      assert.equal(svg1, svg2);
      assert.ok(svg1.startsWith('<svg '));
      assert.ok(svg1.includes('HUMAN GATE'));

      const mermaid = exportArchitectureMermaid(spec);
      assert.ok(mermaid.startsWith('flowchart LR'));
    }
  });

  test('inspectN8nWorkflow extracts env checklists safely and blocks inline secrets or localhost URLs', () => {
    const safe = inspectN8nWorkflow({
      name: 'Safe Dispatch Pipeline',
      nodes: [
        { name: 'Webhook Trigger', type: 'n8n-nodes-base.webhook', parameters: { url: 'https://api.example.com/hook?token={{$env.HOOK_SECRET}}' } },
        { name: 'Founder Approval Gate', type: 'n8n-nodes-base.manual', credentials: { polarApi: { name: 'Polar' } } },
      ],
    });
    assert.equal(safe.executionState, 'non-executable-static-preview');
    assert.deepEqual(safe.envChecklist, ['HOOK_SECRET']);
    assert.deepEqual(safe.credentialsChecklist, ['polarApi']);
    assert.deepEqual(safe.humanCheckpoints, ['Founder Approval Gate']);

    const syntheticLeak = ['sk', 'fakeTestFixture0000111122223333'].join('-');
    assert.throws(
      () =>
        inspectN8nWorkflow({
          name: 'Leaky Flow',
          nodes: [{ name: 'HTTP', type: 'n8n-nodes-base.httpRequest', parameters: { auth: syntheticLeak } }],
        }),
      /Unsafe inline secret/,
    );

    assert.throws(
      () =>
        inspectN8nWorkflow({
          name: 'SSRF Flow',
          nodes: [{ name: 'HTTP', type: 'n8n-nodes-base.httpRequest', parameters: { url: 'http://127.0.0.1:8080/internal' } }],
        }),
      /Private internal URL/,
    );
  });

  test('CLI renders SVG and Mermaid artifacts in a clean temporary directory', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'aether-cli-test-'));
    try {
      const stdout = execFileSync(process.execPath, [join(ROOT, 'src', 'cli.mjs'), '--blueprint', 'ai-native-company', '--out', outDir], {
        encoding: 'utf8',
      });
      const parsed = JSON.parse(stdout);
      assert.equal(parsed.audit.pass, true);
      assert.ok(existsSync(join(outDir, 'ai-native-company.svg')));
      assert.ok(existsSync(join(outDir, 'ai-native-company.mmd')));
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});

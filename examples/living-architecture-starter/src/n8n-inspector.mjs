const SECRET_RE = /\b(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9\-_.]{16,})\b/i;
const PRIVATE_HOST_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+)/i;

function scanValue(value, envVars, context) {
  if (typeof value === 'string') {
    if (SECRET_RE.test(value)) {
      throw new Error(`Unsafe inline secret pattern in ${context}`);
    }
    if (PRIVATE_HOST_RE.test(value)) {
      throw new Error(`Private internal URL rejected in ${context}`);
    }
    for (const match of value.matchAll(/\$env\.([A-Z0-9_]+)/g)) {
      envVars.add(match[1]);
    }
  } else if (Array.isArray(value)) {
    value.forEach((item, idx) => scanValue(item, envVars, `${context}[${idx}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, val] of Object.entries(value)) {
      scanValue(val, envVars, `${context}.${key}`);
    }
  }
}

export function inspectN8nWorkflow(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.nodes) || raw.nodes.length === 0) {
    throw new Error('Workflow must define a non-empty nodes array');
  }
  const name = String(raw.name || 'Untitled Workflow').trim();
  const envVars = new Set();
  const credentials = new Set();
  const humanCheckpoints = [];

  scanValue(name, envVars, 'workflow.name');

  const nodes = raw.nodes.map((node, index) => {
    const label = String(node.name || `Node ${index + 1}`);
    const nodeType = String(node.type || 'n8n-nodes-base.noOp');
    scanValue(node.parameters || {}, envVars, `nodes[${index}].parameters`);

    for (const credKey of Object.keys(node.credentials || {})) {
      credentials.add(credKey);
    }

    const lower = `${label} ${nodeType}`.toLowerCase();
    const isHumanGate = /approval|gate|review|manual|wait/.test(lower);
    if (isHumanGate) humanCheckpoints.push(label);

    return {
      name: label,
      nodeType,
      isHumanGate,
    };
  });

  return {
    name,
    mode: 'visual-preview-only',
    executionState: 'non-executable-static-preview',
    nodeCount: nodes.length,
    nodes,
    envChecklist: [...envVars].sort(),
    credentialsChecklist: [...credentials].sort(),
    humanCheckpoints,
  };
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function validateLivingSpec(spec) {
  if (!spec || typeof spec !== 'object') {
    throw new Error('Specification must be an object');
  }
  if (spec.schemaVersion !== 'starlight.living_architecture.v1') {
    throw new Error(`Unsupported schemaVersion: ${spec.schemaVersion}`);
  }
  if (!spec.id || !spec.title) {
    throw new Error('Specification requires non-empty id and title');
  }
  if (!Array.isArray(spec.lanes) || spec.lanes.length < 3) {
    throw new Error(`${spec.id}: at least 3 lanes required`);
  }
  if (!Array.isArray(spec.nodes) || spec.nodes.length < 3) {
    throw new Error(`${spec.id}: at least 3 nodes required`);
  }
  if (!Array.isArray(spec.edges) || spec.edges.length < 2) {
    throw new Error(`${spec.id}: at least 2 edges required`);
  }

  const laneIds = new Set(spec.lanes.map((l) => l.id));
  const nodeMap = new Map(spec.nodes.map((n) => [n.id, n]));
  const findings = [];

  for (const node of spec.nodes) {
    if (!laneIds.has(node.laneId)) {
      throw new Error(`${spec.id}: node "${node.id}" references unknown lane "${node.laneId}"`);
    }
  }
  for (const edge of spec.edges) {
    if (!nodeMap.has(edge.from) || !nodeMap.has(edge.to)) {
      throw new Error(`${spec.id}: edge "${edge.id}" connects unknown node`);
    }
    if (edge.trustCrossing) {
      const target = nodeMap.get(edge.to);
      if (!target.authBoundary?.trim() || !target.failureFallback?.trim()) {
        findings.push(`${spec.id}: trustCrossing target "${target.id}" missing authBoundary/failureFallback`);
      }
    }
  }

  const humanGateCount = spec.nodes.filter((n) => n.humanGate).length;
  if (humanGateCount === 0 || !Array.isArray(spec.humanApprovalGates) || spec.humanApprovalGates.length === 0) {
    findings.push(`${spec.id}: requires at least one humanGate node and humanApprovalGates entry`);
  }

  return {
    pass: findings.length === 0,
    trustCrossingCount: spec.edges.filter((e) => e.trustCrossing).length,
    humanGateCount,
    findings,
  };
}

export function renderArchitectureSvg(spec) {
  validateLivingSpec(spec);
  const lanes = [...spec.lanes].sort((a, b) => a.order - b.order);
  const laneWidth = 280;
  const gap = 36;
  const padX = 24;
  const padY = 24;
  const laneMap = new Map();
  const nodeMap = new Map();

  let maxRows = 1;
  for (const lane of lanes) {
    const laneNodes = spec.nodes.filter((n) => n.laneId === lane.id);
    if (laneNodes.length > maxRows) maxRows = laneNodes.length;
  }

  const height = padY * 2 + 64 + maxRows * 110;
  const width = padX * 2 + lanes.length * laneWidth + (lanes.length - 1) * gap;

  const laneBlocks = lanes
    .map((lane, idx) => {
      const x = padX + idx * (laneWidth + gap);
      const y = padY;
      const laneHeight = height - padY * 2;
      laneMap.set(lane.id, { x, y });
      return `  <g>
    <rect x="${x}" y="${y}" width="${laneWidth}" height="${laneHeight}" rx="10" fill="#0f1829" stroke="#283854" />
    <text x="${x + 14}" y="${y + 26}" fill="#a9e4d2" font-size="12" font-weight="700" font-family="ui-sans-serif,system-ui">${escapeXml(lane.title)}</text>
    <text x="${x + 14}" y="${y + 42}" fill="#8b9ab5" font-size="10" font-family="ui-monospace,monospace">${escapeXml(lane.trustZone)}</text>
  </g>`;
    })
    .join('\n');

  const nodeBlocks = spec.nodes
    .map((node) => {
      const laneBox = laneMap.get(node.laneId);
      const x = laneBox.x + 14;
      const y = laneBox.y + 60 + node.row * 106;
      const w = laneWidth - 28;
      const h = 84;
      nodeMap.set(node.id, { x, y, w, h, cx: x + w / 2, cy: y + h / 2 });
      const stroke = node.humanGate ? '#f6cc86' : '#3a4e73';
      return `  <g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="#131f35" stroke="${stroke}" stroke-width="${node.humanGate ? 2 : 1}" />
    <text x="${x + 12}" y="${y + 24}" fill="#ffffff" font-size="13" font-weight="600" font-family="ui-sans-serif,system-ui">${escapeXml(node.label)}</text>
    <text x="${x + 12}" y="${y + 44}" fill="#9eb2d1" font-size="11" font-family="ui-sans-serif,system-ui">${escapeXml(node.provider)}</text>
    <text x="${x + 12}" y="${y + 62}" fill="#7f95b8" font-size="10" font-family="ui-monospace,monospace">${escapeXml(node.protocol)}${node.humanGate ? ' · HUMAN GATE' : ''}</text>
  </g>`;
    })
    .join('\n');

  const edgeBlocks = spec.edges
    .map((edge) => {
      const from = nodeMap.get(edge.from);
      const to = nodeMap.get(edge.to);
      const x1 = from.x + from.w;
      const y1 = from.cy;
      const x2 = to.x;
      const y2 = to.cy;
      const midX = (x1 + x2) / 2;
      const d = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
      const stroke = edge.trustCrossing ? '#a9e4d2' : '#657fa8';
      const dash = edge.trustCrossing ? ' stroke-dasharray="5 4"' : '';
      return `  <path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.6"${dash} marker-end="url(#arrow)" />`;
    })
    .join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(spec.title)}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#a9e4d2" />
    </marker>
  </defs>
  <rect width="${width}" height="${height}" fill="#080e1a" />
${laneBlocks}
${edgeBlocks}
${nodeBlocks}
</svg>\n`;
}

export function exportArchitectureMermaid(spec) {
  validateLivingSpec(spec);
  const lines = ['flowchart LR'];
  for (const lane of [...spec.lanes].sort((a, b) => a.order - b.order)) {
    lines.push(`  subgraph ${lane.id}["${lane.title}"]`);
    for (const node of spec.nodes.filter((n) => n.laneId === lane.id)) {
      lines.push(`    ${node.id}["${node.label}\\n${node.protocol}"]`);
    }
    lines.push('  end');
  }
  for (const edge of spec.edges) {
    lines.push(`  ${edge.from} -->|${edge.label}| ${edge.to}`);
  }
  return `${lines.join('\n')}\n`;
}

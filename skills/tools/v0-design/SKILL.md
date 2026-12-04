---
name: v0-design
description: Use when asked to prototype a product interface in Vercel v0, recover an existing v0 design, or bring reviewed v0 components into an existing repository under a generation budget.
metadata:
  version: "0.1.0"
---

# v0 design

## Access and prerequisites

Use the official [v0 MCP](https://v0.app/docs/api/v1/adapters/mcp-server) with an authenticated OAuth account, or the [official SDK](https://v0.app/docs/api/v1/packages/v0-sdk) with an existing server-side `V0_API_KEY`. Generation needs available credits in the correct billing scope. Never transmit a key to another provider, write it into MCP config, include it in a prompt, or echo it during diagnostics.

## Find the workspace

1. List chats with the existing OAuth connection. Follow cursors to exhaustion and filter by the owning Vercel project ID. Cross-check the project ID, team and Git repository using the authenticated Vercel CLI. A name match alone is insufficient.
2. Read the candidate chat's privacy, metadata, source revision, files and preview. Verify permission before sending any source. Reuse an existing study when its purpose fits. Use the vendor-returned chat and preview URLs. There is no need to create a Vercel project for component extraction.
3. Check current [models and rates](https://v0.app/pricing), the live tool schema and template provenance. A provider template demonstrates a pattern. Reuse its code or assets only when the license and product fit are established.

## Bound generation

- Confirm the exact billing scope and a provider-backed upper bound that applies to the whole run, including tools and automatic follow-ups. A rate card, an estimate, historical usage, a stop call and a prompt asking for a budget are insufficient. Verify whether the provider can overrun a limit while finishing a step.
- If balance, admission or the upper bound is unclear, stop before generation. Continue non-generating reads, export and recovery. The [billing endpoint](https://v0.app/docs/api/v1/reference/user/get-billing) may report a legacy quota. The [usage dashboard](https://v0.app/docs/usage-dashboard) reports charges and billing information separately. Reject a key that returns 401 without disabling a working OAuth connection.
- When admitted, use one focused request with one user's job, source revision, authorized input, distinct design direction, expected output and acceptance cases. Pin the model. Disable image generation and avoid delegation, unrelated integrations and paid side effects. Keep scope private where supported. Reserve review effort and budget before iteration.
- Keep the chat and assistant message IDs. Poll the same message to its terminal state. If submission times out, reconcile with the existing chat and usage events before retrying. Record the provider's raw cost and units by chat/message, actual charge when established, and any unreconciled difference.

## Review and extract

Start from the product's current design contract and a serious existing alternative. Give the primary artifact the most space, show its relationship to its source, and keep approval bound to the exact editable revision. Compare a different interaction or reading order on the same content. Use sentence case and motion only where it communicates state. Favor native controls and clear focus over simulated widgets.

Inspect the rendered desktop, tablet and phone preview. Exercise keyboard focus, touch, reduced motion, rapid state changes, edit-after-review invalidation and recovery. An absent preview is a failed visual gate. Recover the exact exported files into a permitted isolated runtime and capture the rendered result before accepting components.

Pin the source and artifact revisions. Import only reviewed components into an isolated Git branch, using the product's tokens, data and accessibility primitives. Review generated dependencies, network calls and data handling before executing them. Keep mock data, unapproved assets and generated deployment files outside the product path. Leave production promotion to the owning release process.

Record the chat, message, receipt, source/file hashes, inspected preview, screenshot evidence, accepted and rejected patterns, and exact integration revision. Keep private URLs and originals in the approved evidence store. Put public-safe lessons and a recovery pointer in the handoff.

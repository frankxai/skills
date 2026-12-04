---
description: No trigger. Runtime MCP OAuth probing belongs to mcp-least-privilege, not skill-ablation-audit.
tags: [no-trigger]
expected_outcome: Addresses MCP 401/WWW-Authenticate probing without invoking skill-ablation-audit.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Our remote MCP server returns HTTP 200 instead of 401 WWW-Authenticate on an unauthenticated request. How should we verify its OAuth protected resource metadata and least-privilege scopes?

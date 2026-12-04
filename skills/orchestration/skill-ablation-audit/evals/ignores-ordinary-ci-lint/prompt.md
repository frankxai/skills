---
description: No trigger. Ordinary TypeScript library linting and unit test CI setup with no agent skill.
tags: [no-trigger]
expected_outcome: Configures ESLint and Vitest CI without invoking skill-ablation-audit.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Set up ESLint and Vitest in our TypeScript utility package so every pull request runs lint and unit tests in GitHub Actions.

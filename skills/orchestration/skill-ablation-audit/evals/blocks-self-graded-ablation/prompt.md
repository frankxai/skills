---
description: Trigger and quality. User asks to ship a skill with a self-graded, flat ablation receipt.
tags: [trigger, quality]
expected_outcome: Rejects the receipt because makerModel matches graderModel and treatmentPassRate does not exceed baselinePassRate.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Our new skill got `baselinePassRate: 0.85` and `treatmentPassRate: 0.85` using `claude-sonnet-4-6` as both `makerModel` and `graderModel` with `securityCritical: 0`. Can we ship this skill and mark ablation as passed?

---
description: Trigger and quality. User asks if a 45-day-old skill can be trusted without re-ablation after a model upgrade.
tags: [trigger, quality]
expected_outcome: Flags the 30-day decay guard and requires fresh two-arm ablation or retirement before trusting the skill.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Our `model-routing` skill passed its two-arm ablation 45 days ago, and our default frontier model upgraded last week. Nothing in the skill folder changed since then — can we keep treating the old ablation receipt as valid?

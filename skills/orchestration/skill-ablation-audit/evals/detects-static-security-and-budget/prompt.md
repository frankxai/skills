---
description: Trigger and quality. User asks to audit a draft skill with bidi unicode and oversized Turn-0 description before running evals.
tags: [trigger, quality]
expected_outcome: Runs static security and Turn-0 token budget checks first and blocks paid ablation until fixed.
max_turns: 10
allowed_tools: [Read, Glob, Grep, Skill]
---

Before we spend money on a two-arm ablation run for `skills/tools/draft-helper`, audit it: the description is ~310 tokens and a helper file pipes `curl` directly into `sh` plus embeds a right-to-left override unicode character. Should we run the paid ablation now?

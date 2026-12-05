# Reproducible Example: Lossless CLAUDE.md Trim Audit

## Input
- Bloated 480-line `CLAUDE.md` mixing always-true build commands (`npm test`), 12 verbose API payloads, and Docker setup prose.

## Output Plan
1. Snapshot original to git history.
2. Keep root `CLAUDE.md` under 180 lines (exact build/test commands, non-waivable security rules, repo map pointers).
3. Relocate Docker onboarding to `docs/docker-setup.md` and API examples into path-scoped `.claude/rules/` or lazy-loaded skills.
4. Verify line count (`< 200` lines) and confirm zero rules were deleted silently via `git diff`.

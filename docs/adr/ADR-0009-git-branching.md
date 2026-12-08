# ADR-0009: Git Branching — main + Short-Lived Branches

## Status
Proposed (2026-12-07)

## Context
Proposed strategy was `main` / `develop` / `feature/*` / `fix/*`. Team: product owner + two AI agents working sequentially on the same tasks.
No production environment yet.

## Decision
Until the first production release: `main` (always green, reviewed) + short-lived `feature/SPR-XXX-short-name` and `fix/...` branches,
merged via pull request after CI passes. Claude and Codex continue on the **same** branch for the same task. Introduce `develop` only if a
staging/release cadence requires it. Conventional Commits with task IDs. No force push, no history rewriting on shared branches.

## Alternatives
- Git Flow with `develop`: extra merge overhead without a release process yet. Revisit at first production release.

## Consequences
+ Simple handoffs; the branch name in HANDOFF.md tells the next agent where to continue.
− Requires discipline to keep `main` releasable.

# ADR-0001: Single Next.js Modular Monolith

## Status
Proposed (2026-12-07)

## Context
Approved stack: Next.js, modular monolith, microservice-ready, API-first, future mobile clients. Product areas (Admin, Business, Partner, API)
must not become separate apps unless justified. Small team of humans + AI agents; limited operations budget.

## Decision
One Next.js (TypeScript, App Router) application serves the web UI, `/api/v1` REST API, Better Auth endpoints and platform admin.
Business logic lives in framework-independent modules under `src/modules`. A worker process is built from the same codebase (ADR-0006).
No monorepo tooling (Turborepo/Nx) in MVP.

## Alternatives
- Separate frontend and backend apps (Next.js + Express/NestJS): rejected — not approved, doubles deployment and contracts.
- Monorepo with multiple Next.js apps per product area: rejected for MVP — no requirement justifies it; revisit for Explore (B2C).

## Consequences
+ One deployable, shared types, simple local setup, in-process module calls.
+ Mobile/external clients reuse `/api/v1`.
− Discipline needed to keep modules decoupled (enforced by dependency-cruiser).
− Web and API scale together until extraction.

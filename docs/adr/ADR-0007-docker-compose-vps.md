# ADR-0007: Docker Compose on a Single Linux VPS

## Status
Proposed (2026-12-07)

## Context
Docker is mandatory; infrastructure must be cost-effective and deployable on a Linux VPS; Kubernetes is excluded for MVP.

## Decision
Docker Compose stack: reverse proxy, `web`, `worker`, one-off `migrate`, `postgres`, `redis`, backup job. Only the proxy exposes ports.
Images built in CI and pulled on the VPS. Managed PostgreSQL may replace the container later without code changes.

## Alternatives
- Kubernetes: excluded. PaaS (Vercel + managed DB): conflicts with worker/long-lived processes and cost/KVKK considerations.

## Consequences
+ Cheap, simple, reproducible. − Single host = single point of failure; mitigated by backups and documented restore; HA later.

# ADR-0005: Transactional Outbox for Integration Events

## Status
Proposed (2026-12-07)

## Context
Booking changes must reliably trigger emails and realtime refresh notifications. Publishing directly after commit can lose events on crashes;
publishing inside the transaction can announce changes that roll back.

## Decision
Use cases write events to `outbox_event` in the same transaction as the business change. The worker dispatches pending events
(`FOR UPDATE SKIP LOCKED`), with retries and exponential backoff, to in-process handlers. Consumers are idempotent via `processed_event`.
Events are versioned (`type` + `type_version`) and contain no guest personal data. Failed events are visible to admins (monitoring).

## Alternatives
- Direct publish after commit: rejected — lossy.
- External broker (RabbitMQ/Kafka) in MVP: rejected — unnecessary infrastructure.
- Pubb as durable bus: rejected — Pubb keeps no history and delivers only to connected clients (ADR-0010). It is a downstream consumer of the outbox.

## Consequences
+ At-least-once delivery with no extra infrastructure.
− Small delivery latency (polling interval); outbox table needs cleanup.

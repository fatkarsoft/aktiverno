-- Baseline (SPR-001-T004).
-- btree_gist enables exclusion constraints that combine equality with range overlap,
-- used to prevent double-assignment of resource units (ADR-0004, DATABASE_DESIGN.md §4 unit_assignment).
CREATE EXTENSION IF NOT EXISTS btree_gist;

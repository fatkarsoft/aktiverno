import { z } from 'zod';
import { ORGANIZATION_KINDS } from '../domain/permissions';

/** Request schemas for organization use cases (validated at the API edge, AGENTS.md §5). Turkey only (ADR-0012). */
const text = (max: number) => z.string().trim().min(1).max(max);

const profileFields = {
  name: text(120),
  legalName: text(200),
  taxNumber: text(40).nullish(),
  contactEmail: z.email().max(254).nullish(),
  contactPhone: text(40).nullish(),
};

/** The kind is chosen once at creation (provider or agency) and cannot change afterwards. */
export const createOrganizationSchema = z.object({ ...profileFields, kind: z.enum(ORGANIZATION_KINDS) }).strict();
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = z.object(profileFields).partial().strict();
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const setActiveOrganizationSchema = z.object({ organizationId: z.string().min(1).max(64) }).strict();

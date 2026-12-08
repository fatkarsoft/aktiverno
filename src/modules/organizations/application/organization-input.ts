import { z } from 'zod';
import { ORGANIZATION_KINDS, ROLES } from '../domain/permissions';

/** Request schemas for organization use cases (validated at the API edge, AGENTS.md §5). Turkey only (ADR-0012). */
const text = (max: number) => z.string().trim().min(1).max(max);

const profileFields = {
  name: text(120),
  legalName: text(200),
  taxNumber: text(40).nullish(),
  contactEmail: z.email().max(254).nullish(),
  contactPhone: text(40).nullish(),
};

export const updateOrganizationSchema = z.object(profileFields).partial().strict();
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const setActiveOrganizationSchema = z.object({ organizationId: z.string().min(1).max(64) }).strict();

const person = { name: text(120), email: z.email().max(254) };

/**
 * Platform admin (ADR-0012): an organization or agency together with its first user (owner). The kind is chosen here
 * once and cannot change afterwards.
 */
export const adminCreateOrganizationSchema = z
  .object({ ...profileFields, kind: z.enum(ORGANIZATION_KINDS), owner: z.object(person).strict() })
  .strict();
export type AdminCreateOrganizationInput = z.infer<typeof adminCreateOrganizationSchema>;

export const adminUpdateOrganizationSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }).strict();

/** An owner or manager adds a staff member (ADR-0012; replaces email invitations). */
export const addMemberSchema = z.object({ ...person, role: z.enum(ROLES) }).strict();
export type AddMemberInput = z.infer<typeof addMemberSchema>;

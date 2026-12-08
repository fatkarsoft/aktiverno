import { z } from 'zod';
import { CAPABILITIES } from '../domain/permissions';
import { CURRENCIES, isTimeZone } from '../domain/organization';

/** Request schemas for organization use cases (validated at the API edge, AGENTS.md §5). */
const text = (max: number) => z.string().trim().min(1).max(max);

export const organizationProfileFields = {
  name: text(120),
  legalName: text(200),
  capabilities: z
    .array(z.enum(CAPABILITIES))
    .min(1)
    .max(2)
    .transform((values) => [...new Set(values)]),
  country: z.string().regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2 code'),
  timeZone: z.string().refine(isTimeZone, 'IANA time zone'),
  defaultCurrency: z.enum(CURRENCIES),
  defaultLocale: z.enum(['tr', 'en']),
  taxNumber: text(40).nullish(),
  contactEmail: z.email().max(254).nullish(),
  contactPhone: text(40).nullish(),
};

export const createOrganizationSchema = z.object(organizationProfileFields).strict();
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;

/** PATCH: any subset of the profile; capabilities are changed by owners too (self-service, Q-11). */
export const updateOrganizationSchema = z.object(organizationProfileFields).partial().strict();
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;

export const setActiveOrganizationSchema = z.object({ organizationId: z.string().min(1).max(64) }).strict();

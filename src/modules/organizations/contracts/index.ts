/** Public API of the organizations module (ADR-0002, ADR-0008). Other code imports only from here. */
export * from './permissions';
export {
  authorize,
  authorizeForKind,
  listMemberships,
  requireKind,
  resolveOrganizationContext,
  type Membership,
  type OrganizationContext,
} from '../application/organization-context';
export {
  activeProvider,
  listProviders,
  mayListenTo,
  membersWithPermission,
  organizationNames,
  type ProviderSummary,
  type Recipient,
} from '../application/directory';
export {
  getActiveOrganization,
  setActiveOrganization,
  updateActiveOrganization,
  type OrganizationProfileView,
} from '../application/manage-organization';
export {
  addMemberSchema,
  adminCreateOrganizationSchema,
  adminUpdateOrganizationSchema,
  setActiveOrganizationSchema,
  updateOrganizationSchema,
  type AddMemberInput,
  type AdminCreateOrganizationInput,
  type UpdateOrganizationInput,
} from '../application/organization-input';
export {
  addMember,
  issueMemberSetPasswordLink,
  listMembers,
  removeMember,
  updateMemberRole,
  updateMemberSchema,
  type MemberView,
} from '../application/members';
export {
  adminCreateOrganization,
  adminGetOrganization,
  adminIssueSetPasswordLink,
  adminListOrganizations,
  adminSetOrganizationStatus,
  type AdminMemberView,
  type AdminOrganizationSummary,
  type CreatedOrganization,
} from '../application/platform-admin';

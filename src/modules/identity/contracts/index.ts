/** Public API of the identity module (ARCHITECTURE.md §3). Other code imports only from here. */
export { authenticate, getCurrentSession, getCurrentUser } from '../application/current-user';
export type { AuthenticatedContext, CurrentUser } from '../application/current-user';
export {
  findOrCreateUser,
  hasPassword,
  issueSetPasswordLink,
  normalizeEmail,
  requirePlatformAdmin,
  revokeUserSessions,
  setUserDisabled,
  SET_PASSWORD_TTL_MS,
  userNames,
  usersWithoutPassword,
  type SetPasswordLink,
} from '../application/accounts';
export {
  forgetPushTokens,
  pushTokensOf,
  registerPushDevice,
  registerPushDeviceSchema,
  unregisterPushDevices,
  type RegisterPushDeviceInput,
} from '../application/push-devices';

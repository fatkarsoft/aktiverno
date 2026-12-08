/** Public API of the identity module (ARCHITECTURE.md §3). Other code imports only from here. */
export { authenticate, getCurrentUser } from '../application/current-user';
export type { AuthenticatedContext, CurrentUser } from '../application/current-user';

import { expect, it } from 'vitest';
import { workspaceTabs } from '../../mobile/src/lib/workspace-tabs';
import { messages, problemMessage } from '../../mobile/src/i18n';

it('gates provider creation and approval independently', () => {
  expect(workspaceTabs('PROVIDER', ['booking:read'])).toEqual({
    newBooking: false,
    approvals: false,
    providers: false,
  });
  expect(workspaceTabs('PROVIDER', ['booking:create']).newBooking).toBe(true);
  expect(workspaceTabs('PROVIDER', ['booking:create']).approvals).toBe(false);
  expect(workspaceTabs('PROVIDER', ['booking:update']).approvals).toBe(true);
});
it('exposes agency destinations only with their permissions', () => {
  expect(workspaceTabs('AGENCY', ['booking:read', 'availability:read', 'booking:update'])).toEqual({
    newBooking: false,
    approvals: false,
    providers: true,
  });
  // An agency request needs the providers' availability as well as booking:create.
  expect(workspaceTabs('AGENCY', ['booking:create']).newBooking).toBe(false);
  expect(workspaceTabs('AGENCY', ['booking:create', 'availability:read']).newBooking).toBe(true);
  expect(workspaceTabs('AGENCY', []).providers).toBe(false);
});
it('looks up problem reasons before codes and falls back for unknown codes', () => {
  expect(problemMessage({ reason: 'ORGANIZATION_SUSPENDED', code: 'FORBIDDEN' })).toBe(
    messages.errors.ORGANIZATION_SUSPENDED,
  );
  expect(problemMessage({ reason: 'UNKNOWN', code: 'FORBIDDEN' })).toBe(messages.errors.FORBIDDEN);
  expect(problemMessage({ code: 'constructor' })).toBe(messages.errors.generic);
});

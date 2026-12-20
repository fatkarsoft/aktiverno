import { expect, it } from 'vitest';
import { blankApprovalTotal, decisionRequest, suggestedApprovalInput } from '../../mobile/src/lib/approval';
import { minorInput, priceMinor } from '../../mobile/src/lib/booking-form';
import { workspaceTabs } from '../../mobile/src/lib/workspace-tabs';
const pending = {
  status: 'PENDING' as const,
  agencyId: 'agency',
  pendingChange: null,
  version: 4,
  unitPriceMinor: null,
};
const change = {
  ...pending,
  status: 'CONFIRMED' as const,
  pendingChange: {
    id: 'change',
    start: '2026-12-15T09:00',
    end: '2026-12-15T10:00',
    units: 3,
    participants: 5,
    holdExpiresAt: '2026-12-12T00:00',
    createdAt: '2026-12-11T00:00',
  },
};
it('uses the reviewed version and a validated price or reason for all four decisions', () => {
  expect(decisionRequest(pending, 'approve', '1.250,50')).toEqual({
    action: 'confirm',
    body: { expectedVersion: 4, totalMinor: 125050 },
  });
  expect(decisionRequest(change, 'approve', '0')).toEqual({
    action: 'change/approve',
    body: { expectedVersion: 4, totalMinor: 0 },
  });
  expect(decisionRequest(pending, 'reject', '  Doldu  ')).toEqual({
    action: 'reject',
    body: { expectedVersion: 4, reason: 'Doldu' },
  });
  expect(decisionRequest(change, 'reject', 'Doldu').action).toBe('change/reject');
});
it('keeps a rate only for a change with an existing rate and rejects incomplete decisions', () => {
  expect(decisionRequest({ ...change, unitPriceMinor: 1000 }, 'approve', '')).toEqual({
    action: 'change/approve',
    body: { expectedVersion: 4 },
  });
  expect(decisionRequest(change, 'approve', '').error).toBe('price');
  expect(decisionRequest(pending, 'approve', '1.250').error).toBe('price');
  expect(decisionRequest(pending, 'reject', ' ').error).toBe('reason');
  expect(decisionRequest({ ...pending, agencyId: null }, 'approve', '50').error).toBe('NOT_PENDING');
  expect(workspaceTabs('PROVIDER', ['booking:cancel']).approvals).toBe(true);
  expect(workspaceTabs('AGENCY', ['booking:update', 'booking:cancel']).approvals).toBe(false);
});
it('shows the total a blank change approval keeps, as the server computes it', () => {
  const rated = { ...change, units: 2, unitPriceMinor: 100_000, totalMinor: 200_000 };
  expect(blankApprovalTotal(rated)).toBe(300_000); // 2 -> 3 vehicles at 1,000 TRY
  expect(blankApprovalTotal({ ...rated, units: 0, totalMinor: 400_000 })).toBe(400_000); // per person -> vehicles
  expect(blankApprovalTotal({ ...rated, unitPriceMinor: null })).toBeNull(); // typed total: an amount is required
  expect(blankApprovalTotal({ ...rated, pendingChange: null })).toBeNull();
});

it('starts an approval from the price definition times the vehicles, read back by the price input', () => {
  const pending = { status: 'PENDING' as const, pendingChange: null, units: 3, suggestedUnitPriceMinor: 150_050 };
  expect(suggestedApprovalInput(pending)).toBe('4501,50');
  expect(priceMinor(suggestedApprovalInput(pending))).toBe(450_150);
  expect(suggestedApprovalInput({ ...pending, suggestedUnitPriceMinor: null })).toBe('');
  expect(suggestedApprovalInput({ ...pending, status: 'CONFIRMED' })).toBe('');
  expect(suggestedApprovalInput({ ...pending, units: 0 })).toBe('');
  expect([minorInput(0), minorInput(150_000), minorInput(5), minorInput(1_234_567)]).toEqual([
    '0',
    '1500',
    '0,05',
    '12345,67',
  ]);
});

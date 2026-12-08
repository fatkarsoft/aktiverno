import type { OutboxHandler } from '@/infrastructure/outbox/outbox';
import { MEMBER_INVITED, sendInvitationEmail } from '@/modules/organizations';

/** Outbox event handlers by event type (ADR-0005). Each must tolerate being called more than once. */
export const outboxHandlers: Record<string, OutboxHandler> = {
  [MEMBER_INVITED]: async (event) => {
    const { invitationId } = event.payload as { invitationId?: unknown };
    if (typeof invitationId !== 'string') throw new Error('MemberInvited without invitationId');
    await sendInvitationEmail(invitationId);
  },
};

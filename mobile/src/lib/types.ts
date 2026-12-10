/** Response shapes of the `/api/v1` endpoints the app reads (server: src/app/api/v1/**). */

export type OrganizationKind = 'PROVIDER' | 'AGENCY';

export type Membership = {
  organizationId: string;
  name: string;
  kind: OrganizationKind;
  status: 'ACTIVE' | 'SUSPENDED';
  roles: string[];
};

/** `GET /api/v1/me` */
export type Me = {
  user: { id: string; name: string; email: string; isPlatformAdmin?: boolean | null };
  memberships: Membership[];
  activeOrganizationId: string | null;
  permissions: string[];
};

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';

/** The fields of `BookingView` the app shows. */
export type Booking = {
  id: string;
  number: number;
  status: BookingStatus;
  activityName: string;
  start: string;
  end: string;
  units: number;
  participants: number;
  leadGuestName: string;
  providerName: string;
  agencyName: string | null;
};

/** `GET /api/v1/bookings` */
export type BookingPage = { data: Booking[]; nextCursor: string | null };

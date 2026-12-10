import type { ApiResponses } from './api-responses';
export type Me = ApiResponses['/me'];
export type Membership = Me['memberships'][number];
export type Booking = ApiResponses['/bookings']['data'][number];
export type BookingStatus = Booking['status'];

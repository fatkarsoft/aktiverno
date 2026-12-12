import type { ApiResponses } from './api-responses';
export type Me = ApiResponses['/me'];
export type Membership = Me['memberships'][number];
export type Booking = ApiResponses['/bookings']['data'][number];
export type BookingStatus = Booking['status'];
export type Dashboard = ApiResponses['/dashboard'];
export type ProviderDashboard = Extract<Dashboard, { kind: 'PROVIDER' }>;
export type AgencyDashboard = Extract<Dashboard, { kind: 'AGENCY' }>;
export type ProviderSummary = ApiResponses['/providers']['data'][number];

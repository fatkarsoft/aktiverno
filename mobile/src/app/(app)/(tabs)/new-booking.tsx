import { BookingForm } from '@/components/booking-form';
import { activeMembership, useSession } from '@/lib/session';

/** The centre "+" tab: a booking (providers) or a booking request to a provider (agencies). */
export default function TabScreen() {
  const { me } = useSession();
  return <BookingForm agency={!!me && activeMembership(me)?.kind === 'AGENCY'} />;
}

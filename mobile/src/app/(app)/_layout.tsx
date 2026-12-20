import { Redirect, Stack } from 'expo-router';
import { Spinner } from 'heroui-native';
import { Screen } from '@/components/screen';
import { activeMembership, destinationOf, useSession } from '@/lib/session';
import { usePush } from '@/lib/use-push';

/** Signed-in screens: leaving the session (sign-out, expired or revoked session) returns to the sign-in screen. */
export default function SignedInLayout() {
  const { signedIn, loading, me, sessionId } = useSession();
  const inOrganization = !!me && activeMembership(me)?.status === 'ACTIVE';
  usePush(signedIn && inOrganization, sessionId);
  if (loading) {
    return (
      <Screen className="items-center justify-center">
        <Spinner />
      </Screen>
    );
  }
  if (!signedIn) return <Redirect href="/sign-in" />;
  if (!me) return <Redirect href="/" />;
  const destination = destinationOf(me);
  const member = activeMembership(me);
  const active = member?.status === 'ACTIVE';
  const provider = member?.kind === 'PROVIDER';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={destination === 'provider' || destination === 'agency'}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
      <Stack.Protected guard={activeMembership(me)?.status === 'ACTIVE' && me.permissions.includes('booking:read')}>
        <Stack.Screen name="booking/[id]" />
      </Stack.Protected>
      <Stack.Protected guard={activeMembership(me)?.status === 'ACTIVE' && me.permissions.includes('booking:update')}>
        <Stack.Screen name="booking-edit/[id]" />
      </Stack.Protected>
      {/* Management screens (SPR-015-T011/T012): provider operations, reports and settings; the API rechecks each. */}
      <Stack.Protected guard={active && provider}>
        <Stack.Screen name="manage/activities" />
        <Stack.Screen name="manage/activity/[id]" />
        <Stack.Screen name="manage/resources" />
        <Stack.Screen name="manage/pool/[id]" />
        <Stack.Screen name="manage/booking-settings" />
        <Stack.Screen name="manage/prices" />
      </Stack.Protected>
      <Stack.Protected
        guard={active && (me.permissions.includes('report:read') || me.permissions.includes('report:read-own'))}
      >
        <Stack.Screen name="manage/reports" />
      </Stack.Protected>
      <Stack.Protected guard={active}>
        <Stack.Screen name="manage/organization" />
        <Stack.Screen name="manage/team" />
      </Stack.Protected>
      <Stack.Protected guard={destination === 'web-only'}>
        <Stack.Screen name="web-only" />
      </Stack.Protected>
      <Stack.Protected guard={destination === 'no-organization'}>
        <Stack.Screen name="no-organization" />
      </Stack.Protected>
    </Stack>
  );
}

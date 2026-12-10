import { Redirect, Stack } from 'expo-router';
import { Spinner } from 'heroui-native';
import { Screen } from '@/components/screen';
import { useSession } from '@/lib/session';

/** Signed-in screens: leaving the session (sign-out, expired or revoked session) returns to the sign-in screen. */
export default function SignedInLayout() {
  const { signedIn, loading } = useSession();
  if (!signedIn && loading) {
    return (
      <Screen className="items-center justify-center">
        <Spinner />
      </Screen>
    );
  }
  if (!signedIn) return <Redirect href="/sign-in" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}

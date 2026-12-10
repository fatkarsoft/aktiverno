import { Redirect } from 'expo-router';
import { Button, Spinner } from 'heroui-native';
import { MessageScreen } from '@/components/message-screen';
import { Screen } from '@/components/screen';
import { errorMessage, tr } from '@/i18n/tr';
import { destinationOf, useSession } from '@/lib/session';

/** Entry: sends the user where they belong, from `/me`, like the web's workspace redirect (ADR-0017). */
export default function Index() {
  const { signedIn, loading, me, problem, reload } = useSession();
  if (loading) {
    return (
      <Screen className="items-center justify-center">
        <Spinner />
      </Screen>
    );
  }
  if (!signedIn) return <Redirect href="/sign-in" />;
  if (!me) {
    return (
      <MessageScreen title={tr.appName} body={errorMessage(problem?.reason)}>
        <Button onPress={() => void reload()}>{tr.retry}</Button>
      </MessageScreen>
    );
  }
  switch (destinationOf(me)) {
    case 'provider':
    case 'agency':
      return <Redirect href="/bookings" />;
    case 'web-only':
      return <Redirect href="/web-only" />;
    case 'no-organization':
      return <Redirect href="/no-organization" />;
  }
}

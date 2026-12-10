import { Button, Text } from 'heroui-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { messages } from '@/i18n';
import { useSession } from '@/lib/session';
import { Screen } from './screen';

/** A full-screen message with the sign-out action (no organization, web-only administration, load errors). */
export function MessageScreen({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  const { signOut } = useSession();
  return (
    <Screen className="justify-center gap-6">
      <View className="gap-2">
        <Text testID="message-title" type="h3">
          {title}
        </Text>
        <Text className="text-muted">{body}</Text>
      </View>
      <View className="gap-3">
        {children}
        <Button testID="sign-out" variant="outline" onPress={() => void signOut()}>
          {messages.signOut}
        </Button>
      </View>
    </Screen>
  );
}

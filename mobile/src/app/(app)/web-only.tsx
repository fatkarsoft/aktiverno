import { Button } from 'heroui-native';
import { Linking } from 'react-native';
import { MessageScreen } from '@/components/message-screen';
import { messages } from '@/i18n';
import { apiBaseUrl } from '@/lib/config';

/** Platform administration stays on the web (owner, 2026-12-10). */
export default function WebOnly() {
  return (
    <MessageScreen title={messages.webOnly.title} body={messages.webOnly.body}>
      <Button onPress={() => void Linking.openURL(`${apiBaseUrl()}/admin`)}>{messages.webOnly.open}</Button>
    </MessageScreen>
  );
}

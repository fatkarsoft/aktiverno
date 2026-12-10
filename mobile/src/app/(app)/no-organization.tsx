import { MessageScreen } from '@/components/message-screen';
import { messages } from '@/i18n';

export default function NoOrganization() {
  return <MessageScreen title={messages.noOrganization.title} body={messages.noOrganization.body} />;
}

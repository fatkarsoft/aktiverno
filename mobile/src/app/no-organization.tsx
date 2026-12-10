import { MessageScreen } from '@/components/message-screen';
import { tr } from '@/i18n/tr';

export default function NoOrganization() {
  return <MessageScreen title={tr.noOrganization.title} body={tr.noOrganization.body} />;
}

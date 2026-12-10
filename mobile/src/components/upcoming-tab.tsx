import { MessageScreen } from './message-screen';
import { messages } from '@/i18n';

export function UpcomingTab({ name }: { name: keyof typeof messages.tabs }) {
  return <MessageScreen title={messages.tabs[name]} body={messages.upcoming} />;
}

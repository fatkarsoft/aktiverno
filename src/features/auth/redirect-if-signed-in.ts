import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/modules/identity';

/** Sign-in/sign-up/forgot screens are for anonymous visitors; a signed-in user goes to the app. */
export async function redirectIfSignedIn() {
  if (await getCurrentUser(await headers())) redirect('/');
}

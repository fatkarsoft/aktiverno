import type { Locale } from '@/shared/request-context';
import type { EmailMessage } from './mailer';

/**
 * Account emails in Turkish and English. The user's name is HTML-escaped; links come from Better Auth
 * and point to BETTER_AUTH_URL. Wording is minimal until the UI sprint defines the final copy.
 */
const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

type Copy = { subject: string; greeting: (name: string) => string; body: string; action: string; ignore: string };

const verification: Record<Locale, Copy> = {
  tr: {
    subject: 'Aktiverno — e-posta adresinizi doğrulayın',
    greeting: (name) => `Merhaba ${name},`,
    body: 'Aktiverno hesabınızı etkinleştirmek için e-posta adresinizi doğrulayın.',
    action: 'E-posta adresimi doğrula',
    ignore: 'Bu hesabı siz oluşturmadıysanız bu e-postayı yok sayabilirsiniz.',
  },
  en: {
    subject: 'Aktiverno — verify your email address',
    greeting: (name) => `Hello ${name},`,
    body: 'Please verify your email address to activate your Aktiverno account.',
    action: 'Verify my email address',
    ignore: 'If you did not create this account, you can ignore this email.',
  },
};

const passwordReset: Record<Locale, Copy> = {
  tr: {
    subject: 'Aktiverno — şifre sıfırlama',
    greeting: (name) => `Merhaba ${name},`,
    body: 'Şifrenizi sıfırlamak için aşağıdaki bağlantıyı kullanın. Bağlantı 1 saat geçerlidir.',
    action: 'Şifremi sıfırla',
    ignore: 'Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.',
  },
  en: {
    subject: 'Aktiverno — reset your password',
    greeting: (name) => `Hello ${name},`,
    body: 'Use the link below to reset your password. The link is valid for 1 hour.',
    action: 'Reset my password',
    ignore: 'If you did not request this, you can ignore this email; your password will not change.',
  },
};

function render(copy: Copy, to: string, name: string, url: string): EmailMessage {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(url);
  return {
    to,
    subject: copy.subject,
    text: `${copy.greeting(name)}\n\n${copy.body}\n\n${url}\n\n${copy.ignore}\n`,
    html:
      `<p>${copy.greeting(safeName)}</p><p>${copy.body}</p>` +
      `<p><a href="${safeUrl}">${copy.action}</a></p><p style="color:#667085">${copy.ignore}</p>`,
  };
}

export const verificationEmail = (locale: Locale, to: string, name: string, url: string) =>
  render(verification[locale], to, name, url);

export const passwordResetEmail = (locale: Locale, to: string, name: string, url: string) =>
  render(passwordReset[locale], to, name, url);

type InvitationCopy = {
  subject: (organization: string) => string;
  body: (inviter: string, organization: string, role: string) => string;
  action: string;
  expiry: string;
  ignore: string;
};

const invitation: Record<Locale, InvitationCopy> = {
  tr: {
    subject: (organization) => `Aktiverno — ${organization} sizi ekibine davet ediyor`,
    body: (inviter, organization, role) =>
      `${inviter}, sizi Aktiverno'da ${organization} organizasyonuna "${role}" rolüyle davet etti.`,
    action: 'Daveti görüntüle',
    expiry: 'Davet 7 gün geçerlidir. Bu e-posta adresiyle giriş yapmanız veya kayıt olmanız gerekir.',
    ignore: 'Bu daveti beklemiyorsanız bu e-postayı yok sayabilirsiniz.',
  },
  en: {
    subject: (organization) => `Aktiverno — ${organization} invited you to their team`,
    body: (inviter, organization, role) => `${inviter} invited you to join ${organization} on Aktiverno as "${role}".`,
    action: 'View invitation',
    expiry: 'The invitation is valid for 7 days. Sign in or sign up with this email address to accept it.',
    ignore: 'If you were not expecting this invitation, you can ignore this email.',
  },
};

/** Invitation to join an organization (names are HTML-escaped; the link points to /invitations/{id}). */
export function invitationEmail(
  locale: Locale,
  to: string,
  details: { inviterName: string; organizationName: string; roleLabel: string; url: string },
): EmailMessage {
  const copy = invitation[locale];
  const text = copy.body(details.inviterName, details.organizationName, details.roleLabel);
  const html = copy.body(
    escapeHtml(details.inviterName),
    escapeHtml(details.organizationName),
    escapeHtml(details.roleLabel),
  );
  return {
    to,
    subject: copy.subject(details.organizationName),
    text: `${text}\n\n${details.url}\n\n${copy.expiry}\n${copy.ignore}\n`,
    html:
      `<p>${html}</p><p><a href="${escapeHtml(details.url)}">${copy.action}</a></p>` +
      `<p>${copy.expiry}</p><p style="color:#667085">${copy.ignore}</p>`,
  };
}

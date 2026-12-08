import type { EmailMessage } from './mailer';

/**
 * Account emails (Turkish only, ADR-0012). The user's name is HTML-escaped; links come from Better Auth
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

const verification: Copy = {
  subject: 'Aktiverno — e-posta adresinizi doğrulayın',
  greeting: (name) => `Merhaba ${name},`,
  body: 'Aktiverno hesabınızı etkinleştirmek için e-posta adresinizi doğrulayın.',
  action: 'E-posta adresimi doğrula',
  ignore: 'Bu hesabı siz oluşturmadıysanız bu e-postayı yok sayabilirsiniz.',
};

const passwordReset: Copy = {
  subject: 'Aktiverno — şifre sıfırlama',
  greeting: (name) => `Merhaba ${name},`,
  body: 'Şifrenizi sıfırlamak için aşağıdaki bağlantıyı kullanın. Bağlantı 1 saat geçerlidir.',
  action: 'Şifremi sıfırla',
  ignore: 'Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz; şifreniz değişmez.',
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

export const verificationEmail = (to: string, name: string, url: string) => render(verification, to, name, url);

export const passwordResetEmail = (to: string, name: string, url: string) => render(passwordReset, to, name, url);

type InvitationCopy = {
  subject: (organization: string) => string;
  body: (inviter: string, organization: string, role: string) => string;
  action: string;
  expiry: string;
  ignore: string;
};

const invitation: InvitationCopy = {
  subject: (organization) => `Aktiverno — ${organization} sizi ekibine davet ediyor`,
  body: (inviter, organization, role) =>
    `${inviter}, sizi Aktiverno'da ${organization} organizasyonuna "${role}" rolüyle davet etti.`,
  action: 'Daveti görüntüle',
  expiry: 'Davet 7 gün geçerlidir. Bu e-posta adresiyle giriş yapmanız veya kayıt olmanız gerekir.',
  ignore: 'Bu daveti beklemiyorsanız bu e-postayı yok sayabilirsiniz.',
};

/** Invitation to join an organization (names are HTML-escaped; the link points to /invitations/{id}). */
export function invitationEmail(
  to: string,
  details: { inviterName: string; organizationName: string; roleLabel: string; url: string },
): EmailMessage {
  const copy = invitation;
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

import nodemailer, { type Transporter } from 'nodemailer';
import { serverEnv } from '@/config/env';

/**
 * Transactional email over SMTP (Mailpit locally; provider pending TD-009 — any SMTP provider works).
 * A narrow interface keeps callers independent of nodemailer and lets tests capture messages.
 */
export type EmailMessage = { to: string; subject: string; text: string; html: string };

export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  const transport: Transporter = nodemailer.createTransport(smtpUrl);
  return {
    async send(message) {
      await transport.sendMail({ from, ...message });
    },
  };
}

let current: Mailer | undefined;

export function mailer(): Mailer {
  if (!current) {
    const env = serverEnv();
    current = createSmtpMailer(env.SMTP_URL, env.EMAIL_FROM);
  }
  return current;
}

/** Test helper: replace the process-wide mailer (e.g. with an in-memory capture). */
export function setMailerForTests(replacement: Mailer | undefined): void {
  current = replacement;
}

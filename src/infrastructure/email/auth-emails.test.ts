import { describe, expect, it } from 'vitest';
import { passwordResetEmail, verificationEmail } from './auth-emails';

describe('auth emails', () => {
  it('renders Turkish and English verification emails with the link', () => {
    const tr = verificationEmail('tr', 'a@example.com', 'Ayşe', 'http://localhost:3000/api/auth/verify-email?token=t');
    expect(tr.subject).toContain('doğrulayın');
    expect(tr.text).toContain('Merhaba Ayşe');
    expect(tr.text).toContain('token=t');
    const en = passwordResetEmail('en', 'a@example.com', 'Ayşe', 'http://localhost:3000/reset');
    expect(en.subject).toContain('reset');
    expect(en.html).toContain('href="http://localhost:3000/reset"');
  });

  it('escapes user-controlled names in HTML', () => {
    const message = verificationEmail('en', 'x@example.com', '<script>alert(1)</script>', 'http://localhost/?a=1&b=2');
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('&lt;script&gt;');
    expect(message.html).toContain('a=1&amp;b=2');
  });
});

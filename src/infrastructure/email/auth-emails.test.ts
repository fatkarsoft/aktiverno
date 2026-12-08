import { describe, expect, it } from 'vitest';
import { invitationEmail, passwordResetEmail, verificationEmail } from './auth-emails';

describe('auth emails (Turkish only)', () => {
  it('renders verification and reset emails with the link', () => {
    const verification = verificationEmail(
      'a@example.com',
      'Ayşe',
      'http://localhost:3000/api/auth/verify-email?token=t',
    );
    expect(verification.subject).toContain('doğrulayın');
    expect(verification.text).toContain('Merhaba Ayşe');
    expect(verification.text).toContain('token=t');
    const reset = passwordResetEmail('a@example.com', 'Ayşe', 'http://localhost:3000/reset');
    expect(reset.subject).toContain('şifre');
    expect(reset.html).toContain('href="http://localhost:3000/reset"');
  });

  it('escapes user-controlled names in HTML', () => {
    const message = verificationEmail('x@example.com', '<script>alert(1)</script>', 'http://localhost/?a=1&b=2');
    expect(message.html).not.toContain('<script>');
    expect(message.html).toContain('&lt;script&gt;');
    expect(message.html).toContain('a=1&amp;b=2');
    const invite = invitationEmail('x@example.com', {
      inviterName: '<b>',
      organizationName: 'A & B',
      roleLabel: 'Sahip',
      url: 'http://x/i/1',
    });
    expect(invite.html).toContain('A &amp; B');
    expect(invite.subject).toContain('A & B');
  });
});

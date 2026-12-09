import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * Opening the dev server through a tunnel (ngrok, Cloudflare): set `BETTER_AUTH_URL` in `.env` to the tunnel's
 * `https://…` address. Its host is then allowed to load dev assets and to call Server Actions (Next.js blocks other
 * origins by default). Nothing is added for localhost; production builds ignore `allowedDevOrigins`.
 */
const publicHost = (() => {
  try {
    const url = new URL(process.env.BETTER_AUTH_URL ?? '');
    return ['localhost', '127.0.0.1'].includes(url.hostname) ? null : url;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // Prisma's generated client and the pg driver must stay server-side Node modules.
  serverExternalPackages: ['pg', 'pino'],
  ...(publicHost
    ? {
        allowedDevOrigins: [publicHost.hostname],
        experimental: { serverActions: { allowedOrigins: [publicHost.host] } },
      }
    : {}),
};

export default withNextIntl(nextConfig);

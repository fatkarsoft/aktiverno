import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // Prisma's generated client and the pg driver must stay server-side Node modules.
  serverExternalPackages: ['pg', 'pino'],
};

export default nextConfig;

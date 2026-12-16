import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // No floating dev badge: demos run on the dev server too.
  devIndicators: false,
  compress: true,

  // Self-contained server bundle — the production Docker stage copies
  // .next/standalone and runs `node server.js` (see apps/web/Dockerfile)
  output: 'standalone',

  // Pin the standalone file-tracing root to THIS app so the output is
  // flat (.next/standalone/server.js). Without this, Next infers the
  // tracing root from turbopack.root (the monorepo root) and nests the
  // bundle under .next/standalone/app/server.js, which breaks the
  // Docker image's `node server.js` entrypoint.
  // Docker builds trace from the repository root instead (NEXT_TRACE_ROOT=/repo), so the
  // pnpm workspace's linked packages are copied into the standalone output.
  outputFileTracingRoot: process.env.NEXT_TRACE_ROOT ?? __dirname,

  // Monorepo root so Turbopack resolves cross-package paths
  // (e.g. tailwind content globs to ../../packages/ui) within
  // the filesystem boundary instead of panicking on root escape.
  turbopack: {
    root: path.join(__dirname, '..', '..'),
  },

  images: {
    domains: ['localhost', 'swg360.industry360.sa', 'storage.industry360.sa'],
    formats: ['image/avif', 'image/webp'],
  },

  experimental: {
    optimizePackageImports: [
      'lucide-react',
      '@radix-ui/react-icons',
      'echarts',
      'recharts',
      'framer-motion',
      '@tanstack/react-query',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
      '@radix-ui/react-tooltip',
      '@radix-ui/react-tabs',
      '@radix-ui/react-popover',
    ],
  },

  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },

  // Without nginx in front (dev, single-container demo) the web server forwards
  // the API and the live socket to the backend, so the browser stays same-origin.
  async rewrites() {
    const target = process.env.API_PROXY_TARGET ?? 'http://localhost:3001';
    return [
      { source: '/api/:path*', destination: `${target}/api/:path*` },
      { source: '/socket.io/:path*', destination: `${target}/socket.io/:path*` },
      { source: '/health', destination: `${target}/health` },
    ];
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },

};

export default nextConfig;

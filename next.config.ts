import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Allow the sandbox's proxied preview and local browser tests to load Next's
  // dev-only assets. This does not change production origin checks.
  allowedDevOrigins: ['127.0.0.1', '*.e2b.app'],
};

export default nextConfig;
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function nextConfig(phase: string): NextConfig {
  return {
    // Isolate Next.js dev server artifacts from production builds (`next build` / E2E `next start`)
    // so running builds or tests while `pnpm dev` is open never deletes `.next/routes-manifest.json`.
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    experimental: {
      optimizePackageImports: ['lucide-react', 'recharts'],
    },
  };
}

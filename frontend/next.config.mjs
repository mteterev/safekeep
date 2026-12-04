import { fileURLToPath } from 'node:url';

const api = process.env.PANEL_API_ORIGIN ?? 'http://127.0.0.1:8787';
const root = fileURLToPath(new URL('.', import.meta.url));

export default {
  output: process.env.NEXT_STANDALONE === '1' ? 'standalone' : undefined,
  outputFileTracingRoot: root,
  turbopack: { root },
  poweredByHeader: false,
  async rewrites() {
    return { fallback: [
      { source: '/api/:path*', destination: `${api}/api/:path*` },
      { source: '/healthz', destination: `${api}/healthz` },
    ] };
  },
};

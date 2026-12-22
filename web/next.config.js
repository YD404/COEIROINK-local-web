const { PHASE_DEVELOPMENT_SERVER } = require('next/constants');

/** @type {(phase: string) => import('next').NextConfig} */
module.exports = (phase) => {
  const base = {
    trailingSlash: true,
    images: {
      unoptimized: true,
    },
    reactStrictMode: true,
  };

  // next dev では /api を server.py（既定: 8000番）へ中継する
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    const target = process.env.API_ORIGIN || 'http://127.0.0.1:8000';
    return {
      ...base,
      async rewrites() {
        return [{ source: '/api/:path*', destination: `${target}/api/:path*` }];
      },
    };
  }

  return { ...base, output: 'export' };
};

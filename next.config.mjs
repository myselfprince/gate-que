/** @type {import('next').NextConfig} */
const scriptSources = ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'];

// React's development error overlay uses eval for source-map call stacks. Production does not.
if (process.env.NODE_ENV !== 'production') scriptSources.splice(1, 0, "'unsafe-eval'");

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSources.join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://cdn.jsdelivr.net",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const nextConfig = {
  redirects() {
    return [
      {
        source: '/leaderboard',
        destination: 'https://g4gate.com/leaderboard',
        permanent: false,
      },
    ];
  },
  outputFileTracingIncludes: {
    '/yearwise': ['./data/yearwise/catalog.json', './data/yearwise/papers/*.json'],
    '/api/{question-link,question-sync}': ['./data/gate-paper-references.json', './data/yearwise/catalog.json', './data/yearwise/papers/*.json'],
    '/api/{chapters,export-*,pdf-jobs,pdf-preview,subject-questions,subject-questions/export,topic-questions}': [
      './data/gate-paper-references.json', './data/yearwise/catalog.json', './data/yearwise/papers/*.json', './data/pdf-fonts/**/*',
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=()' }
        ]
      },
      {
        source: '/gatemock',
        headers: [{ key: 'Content-Security-Policy', value: `${contentSecurityPolicy}; frame-src 'self' https://www.youtube-nocookie.com` }]
      },
      {
        source: '/gatemock/admin/:path*',
        headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy.replace("img-src 'self' data: blob:", "img-src 'self' data: blob: https://gateoverflow.in https://*.gateoverflow.in") }]
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }]
      }
    ];
  }
};

export default nextConfig;

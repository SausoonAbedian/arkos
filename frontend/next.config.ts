import type { NextConfig } from "next";

// Everything comes from this site itself: no third-party scripts, fonts, images or connections.
// Next.js starts its pre-built pages with inline scripts, which is why those are allowed.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  // Photos can be up to 10 MB. A larger one has to arrive whole enough for the API to refuse it.
  experimental: { proxyClientMaxBodySize: "11mb" },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"] },
    },
  },
  // About used to be a page. It is a card of the homepage now.
  redirects: async () => [{ source: "/about", destination: "/#about", permanent: false }],
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
};

export default nextConfig;

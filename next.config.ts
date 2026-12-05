import type { NextConfig } from "next";
import { csp } from "./src/lib/csp";

const nextConfig: NextConfig = {
  // No cacheComponents: OpenNext on Cloudflare Workers can't run it yet (opennextjs-cloudflare#1450).
  // Revisit when that is fixed, and update .claude/CLAUDE.md.
  poweredByHeader: false,
  // Images are pre-sized static files and this Worker has no Images binding (RESEARCH Pitfall 1).
  images: { unoptimized: true },
  // The Worker gets no runtime APP_ENV, so inline it at build time for request-time pages (RESEARCH Pitfall 1). Never put a secret here.
  env: { APP_ENV: process.env.APP_ENV ?? "" },
  // The media library's upload action takes a video of up to 15 MB (MEDIA_LIMITS), plus multipart overhead. It applies to every server
  // action; each one checks its own sizes (car photos and help screenshots 3 MB).
  experimental: { serverActions: { bodySizeLimit: "18mb" } },
  // Clickjacking and sniffing guards on everything. The content policy (src/lib/csp.ts) comes with every page from the proxy, with its nonce;
  // it is set here only for the HTML the proxy never sees (the API's own pages, the offline screen), with no nonce. Never on a page path: on
  // Workers a header set here wins over the proxy's (OpenNext), so a second policy would block the page's scripts.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: csp(true) }] },
      { source: "/offline.html", headers: [{ key: "Content-Security-Policy", value: csp(true) }] },
      // After the general rule: when two rules set the same key on a path the last one wins (Next, "Header Overriding Behavior"), so the
      // link's token never goes in a Referer.
      { source: "/sign-in/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default nextConfig;

import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import config from "../next.config";

vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => ({}) }));
const { proxy } = await import("./proxy");

afterEach(() => vi.unstubAllEnvs());
// The E2E run's shape: a production build, open, no bindings. The proxy then lets every page through with its policy.
const open = async (path: string) => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_ADMIN_OPEN", "1");
  const res = await proxy(new NextRequest(`https://demo.example${path}`));
  return { sent: res.headers.get("content-security-policy")!, rendered: res.headers.get("x-middleware-request-content-security-policy")! };
};
const directive = (csp: string, d: string) => csp.split("; ").find((x) => x.startsWith(d))!;

describe("the content policy", () => {
  it("comes with every page from the proxy, with a fresh nonce the page is rendered under, and no inline script without it (#279)", async () => {
    const a = await open("/leads");
    const b = await open("/leads");
    expect(a.sent).toBe(a.rendered); // Next takes the nonce from the request's policy
    const script = directive(a.sent, "script-src");
    expect(script).toMatch(/^script-src 'self' 'nonce-[A-Za-z0-9+/]{22}==' /);
    expect(script).not.toContain("unsafe-inline");
    expect(directive(b.sent, "script-src")).not.toBe(script);
  });

  it("on every sign-in page keeps frame-ancestors none and form-action self, and has no analytics origin", async () => {
    for (const path of ["/sign-in", "/sign-in/link", "/sign-in/code"]) {
      const { sent } = await open(path);
      expect(sent, path).toContain("frame-ancestors 'none'");
      expect(sent, path).toContain("form-action 'self'");
      expect(sent, path).toContain("default-src 'self'");
      expect(sent, path).not.toContain("cloudflareinsights");
      for (const d of ["script-src", "connect-src", "frame-src"]) expect(directive(sent, d), `${path} ${d}`).toContain("https://challenges.cloudflare.com");
    }
  });

  it("elsewhere still allows the analytics origins", async () => {
    expect((await open("/leads")).sent).toContain("static.cloudflareinsights.com");
    expect((await open("/leads")).sent).not.toContain("challenges.cloudflare.com");
    expect((await open("/sign-inx")).sent).toContain("cloudflareinsights");
  });
});

// In headers(), the last rule that sets a key on a path wins. On Workers a header set there also wins over the proxy's (OpenNext), so the
// config must never send a policy on a page path.
const rules = await config.headers!();
const ruleFor = (source: string) => new Map(rules.find((r) => r.source === source)!.headers.map((h) => [h.key, h.value]));

describe("next.config headers", () => {
  it("sends no policy on page paths, and a nonce-free one with no inline scripts on the API's own pages", () => {
    for (const source of ["/:path*", "/sign-in/:path*"]) expect(ruleFor(source).has("Content-Security-Policy"), source).toBe(false);
    const api = ruleFor("/api/:path*").get("Content-Security-Policy")!;
    expect(directive(api, "script-src")).not.toMatch(/nonce|unsafe-inline/);
    expect(ruleFor("/sign-in/:path*").get("Referrer-Policy")).toBe("no-referrer");
    expect(ruleFor("/:path*").get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });
});

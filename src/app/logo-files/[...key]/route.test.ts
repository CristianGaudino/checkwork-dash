import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const get = vi.fn(async (key: string) => ({ body: new Blob([key]).stream() }));
vi.mock("@/lib/leads/bindings", () => ({ getBindings: () => ({ LEAD_PHOTOS: { get } }) }));
const { GET } = await import("./route");

const fetchKey = (key: string) => GET(new Request("https://x.test"), { params: Promise.resolve({ key: key.split("/") }) });

describe("/logo-files", () => {
  it("serves the open dealer's logo from its part of the bucket, with its type, cached for a year, an SVG sandboxed", async () => {
    get.mockClear();
    const r = await fetchKey("brand/logo-on-light-0123456789abcdef.svg");
    expect(r.status).toBe(200);
    expect(get).toHaveBeenCalledWith("dealers/checkwork-motors/brand/logo-on-light-0123456789abcdef.svg");
    expect(r.headers.get("content-type")).toBe("image/svg+xml");
    expect(r.headers.get("cache-control")).toContain("immutable");
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect((await fetchKey("brand/logo-on-dark-0123456789abcdef.png")).headers.get("content-type")).toBe("image/png");
  });

  it("serves nothing else from the bucket", async () => {
    get.mockClear();
    for (const key of ["cars/4710001/3f9a1c2e-0000-4000-8000-000000000001.jpg", "brand/logo.svg", "brand/../trade-in/x.jpg", "brand/logo-on-light-0123456789abcdef.html", "brand/logo-on-light-0123456789ABCDEF.svg"])
      expect((await fetchKey(key)).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });
});

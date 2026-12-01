import { afterEach, describe, expect, it, vi } from "vitest";
import { hex, hmacKey, sha256Hex } from "./cron";

vi.mock("server-only", () => ({}));
afterEach(() => vi.unstubAllEnvs());

// Known answers: stored site key hashes, sign-in HMACs, unsubscribe and photo signatures must all still verify (#239).
describe("the WebCrypto helpers", () => {
  it("SHA-256 as lower-case hex (FIPS 180-2's 'abc')", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hex(new Uint8Array([0, 15, 255]).buffer)).toBe("000fff");
  });

  it("HMAC-SHA-256 as hex and base64url (RFC 4231 test case 2), and the key verifies what it signed", async () => {
    const data = new TextEncoder().encode("what do ya want for nothing?");
    const sig = await crypto.subtle.sign("HMAC", await hmacKey("Jefe", ["sign"]), data);
    expect(hex(sig)).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
    expect(Buffer.from(sig).toString("base64url")).toBe("W9zBRr9gdU5qBCQmCJV1x1oAPwidJzmDnexYuWTsOEM");
    expect(await crypto.subtle.verify("HMAC", await hmacKey("Jefe", ["verify"]), sig, data)).toBe(true);
  });

  it("gives the same site key hash and sign-in HMAC as before", async () => {
    const { hashSiteKey } = await import("./tenancy/directory");
    expect(await hashSiteKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    vi.stubEnv("SIGN_IN_SECRET", "sixteen-chars-secret");
    const { hmac } = await import("./auth/email-signin");
    expect(await hmac("code|a1|123456")).toBe("0dc029299099d16f8775631c58044fec00b06c0620b6cfed9337291224d9cd23");
  });
});

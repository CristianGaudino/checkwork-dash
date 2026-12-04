import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { sendDuePosts } = await import("./scheduler");
const { postsStore } = await import("./collections");

const post = (id: string, over: object) => ({ id, network: "Facebook" as const, text: "t", status: "scheduled" as const, createdAt: 1, ...over });

describe("sendDuePosts", () => {
  beforeEach(async () => {
    await postsStore.reset();
    for (const p of await postsStore.list()) await postsStore.remove(p.id);
  });
  it("posts what is due, leaves what is not, and posts nothing twice", async () => {
    await postsStore.put(post("due", { scheduledFor: 1000 }));
    await postsStore.put(post("later", { scheduledFor: 9000 }));
    await postsStore.put(post("draft", { status: "draft" }));
    expect(await sendDuePosts(5000)).toBe(1);
    expect((await postsStore.get("due"))?.status).toBe("posted");
    expect((await postsStore.get("later"))?.status).toBe("scheduled");
    expect((await postsStore.get("draft"))?.status).toBe("draft");
    expect(await sendDuePosts(5000)).toBe(0);
  });
  it("keeps a post scheduled when sending fails, and tries it again after a pause", async () => {
    const { runAsDealer } = await import("@/lib/tenancy/current");
    // A real dealer (not a demo) with no keys: posting is not connected.
    await runAsDealer("test-motors", async () => {
      await postsStore.put(post("due", { scheduledFor: 1000 }));
      expect(await sendDuePosts(5000)).toBe(0);
      expect((await postsStore.get("due"))?.status).toBe("scheduled");
      expect(await sendDuePosts(5000 + 60_000)).toBe(0); // claimed a minute ago: left alone
      for (const k of ["META_PAGE_ID", "META_PAGE_ACCESS_TOKEN", "META_INSTAGRAM_ID"]) vi.stubEnv(k, "x");
      expect(await sendDuePosts(5000 + 6 * 60_000)).toBe(0); // after the pause it is tried again: with keys and no adapter, still not sent
      expect((await postsStore.get("due"))?.status).toBe("scheduled");
      await postsStore.remove("due");
    });
    vi.unstubAllEnvs();
  });
  it("posts a due TikTok video like the others: simulated on a demo, kept where TikTok is not connected, held once it is live", async () => {
    await postsStore.put(post("demo", { network: "TikTok", format: "reel", scheduledFor: 1000 }));
    expect(await sendDuePosts(5000)).toBe(1);
    expect(await postsStore.get("demo")).toMatchObject({ status: "posted", simulated: true });
    const { runAsDealer } = await import("@/lib/tenancy/current");
    await runAsDealer("test-motors", async () => {
      await postsStore.put(post("tt", { network: "TikTok", format: "reel", scheduledFor: 1000 }));
      expect(await sendDuePosts(5000)).toBe(0);
      expect((await postsStore.get("tt"))?.status).toBe("scheduled");
      vi.stubEnv("DEALER_SECRETS_KEY", Buffer.alloc(32, 3).toString("base64"));
      for (const k of ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"]) vi.stubEnv(k, "x");
      const { saveSecrets, removeSecret } = await import("@/lib/dealer-secrets");
      await saveSecrets({ TIKTOK_REFRESH_TOKEN: "x" });
      expect(await sendDuePosts(5000 + 6 * 60_000)).toBe(1); // after the pause, held: saved as posted, with no figures
      const held = await postsStore.get("tt");
      expect(held?.status).toBe("posted");
      expect(held?.simulated).toBeUndefined();
      expect(held?.reach).toBeUndefined();
      await removeSecret("TIKTOK_REFRESH_TOKEN");
      await postsStore.remove("tt");
    });
    vi.unstubAllEnvs();
  });
});

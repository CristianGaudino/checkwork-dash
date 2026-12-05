import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
const { claimSend, jobState, releaseLease, releaseSend, takeLease } = await import("./job-state");

describe("a job's lease", () => {
  it("is held by one run at a time, until it is released or runs out", async () => {
    await jobState.reset();
    const mine = await takeLease("sync", 1_000, 500);
    expect(mine).toBe(1_500);
    expect(await takeLease("sync", 1_200, 500)).toBe(0); // another run while it is held
    await releaseLease("sync", mine);
    const next = await takeLease("sync", 1_300, 500);
    expect(next).toBe(1_800);
    expect(await takeLease("sync", 1_900, 500)).toBe(2_400); // the last one ran out without being released
    await releaseLease("sync", next); // too late: it is another run's now, and stays theirs
    expect(await takeLease("sync", 2_000, 500)).toBe(0);
  });

  it("goes to one of two runs taking it at once, even at the job's first run", async () => {
    await jobState.reset();
    const got = await Promise.all([takeLease("sync", 1_000, 500), takeLease("sync", 1_000, 500)]);
    expect(got.filter(Boolean)).toEqual([1_500]);
    // The other order of the same race: a run that looked before the first one wrote the record must not undo its lease.
    await jobState.reset();
    expect(await takeLease("cron", 1_000, 500)).toBe(1_500);
    const stale = vi.spyOn(jobState, "get").mockResolvedValue(undefined);
    expect(await takeLease("cron", 1_000, 500)).toBe(0);
    stale.mockRestore();
  });
});

describe("a send's claim", () => {
  it("goes to one of two runs at once, is given back for a retry, and starts afresh with a new day", async () => {
    await jobState.reset();
    expect((await Promise.all([claimSend("digest", "2026-12-05", "a"), claimSend("digest", "2026-12-05", "a")])).sort()).toEqual([false, true]);
    expect(await claimSend("digest", "2026-12-05", "b")).toBe(true);
    await releaseSend("digest", "2026-12-05", "a");
    expect(await claimSend("digest", "2026-12-05", "a")).toBe(true);
    expect(await claimSend("digest", "2026-12-06", "a")).toBe(true);
    expect(await jobState.get("digest")).toEqual({ id: "digest", done: "2026-12-06", to: ["a"] });
  });
});

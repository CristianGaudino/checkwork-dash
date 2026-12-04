import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
const { jobState, releaseLease, takeLease } = await import("./job-state");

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
});

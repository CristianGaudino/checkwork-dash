import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// Counts the directory reads of a dealer row, so a job reads its dealer once.
const reads = vi.hoisted(() => ({ n: 0 }));
vi.mock("./directory", async (orig) => {
  const real = await orig<typeof import("./directory")>();
  return { ...real, dealerById: (id: string) => (reads.n++, real.dealerById(id)) };
});
const { dealerJob } = await import("./jobs");
const { heartbeatUrl, runForDealers, scheduledRun, syncsHere } = await import("./run-jobs");
const { currentDealer } = await import("./current");

const call = (dealer: string, key = "k") => new Request(`https://x/api/job?dealer=${dealer}`, { method: "POST", headers: { authorization: `Bearer ${key}` } });
afterEach(() => vi.unstubAllEnvs());

describe("a scheduled job's route", () => {
  it("runs inside the dealer the Worker names, behind the cron key only", async () => {
    vi.stubEnv("CRON_KEY", "k");
    const run = vi.fn(async () => ({ dealer: (await currentDealer()).id }));
    expect(await (await dealerJob(call("test-motors"), run)).json()).toEqual({ dealer: "test-motors" });
    expect(await (await dealerJob(call("checkwork-motors"), run)).json()).toEqual({ dealer: "checkwork-motors" });
    expect((await dealerJob(call("test-motors", "wrong"), run)).status).toBe(404);
    expect((await dealerJob(call("nobody-motors"), run)).status).toBe(404);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("reads the dealer from the directory once", async () => {
    vi.stubEnv("CRON_KEY", "k");
    reads.n = 0;
    await dealerJob(call("test-motors"), async () => ({ dealer: (await currentDealer()).id }));
    expect(reads.n).toBe(1);
  });

  it("answers 500 with its counts when the digest's or the report's email did not go, so the Worker counts it as failed", async () => {
    vi.stubEnv("CRON_KEY", "k");
    const res = await dealerJob(call("test-motors"), async () => ({ sent: 1, notSent: 1 }));
    expect([res.status, await res.json()]).toEqual([500, { sent: 1, notSent: 1 }]);
    expect((await dealerJob(call("test-motors"), async () => ({ sent: 2 }))).status).toBe(200);
  });

  it("stays ok when a reminder did not go: it is logged and tried again on later days, so it must not fail every morning", async () => {
    vi.stubEnv("CRON_KEY", "k");
    expect((await dealerJob(call("test-motors"), async () => ({ sent: 1, failed: 1 }))).status).toBe(200); // sendReminders' answer
  });

  it("answers 404 when the job does not apply to that dealer", async () => {
    vi.stubEnv("CRON_KEY", "k");
    expect((await dealerJob(call("test-motors"), async () => null)).status).toBe(404);
  });
});

describe("a job for every dealer", () => {
  it("runs for each in turn, one failing never stops the next, and says how many failed, with ids and counts only in the logs", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const failed = await runForDealers([{ id: "a" }, { id: "b" }, { id: "c" }], "purge-leads", async (d) => {
      seen.push(d.id);
      if (d.id === "b") throw new Error("D1_ERROR: pat@example.com"); // a database error carries the values it was given
      return { deleted: 2 };
    });
    expect(seen).toEqual(["a", "b", "c"]);
    expect(failed).toBe(1);
    expect(log.mock.calls.map((c) => c[0])).toEqual(['{"job":"purge-leads","dealer":"a","deleted":2}', '{"job":"purge-leads","dealer":"c","deleted":2}']);
    expect(error.mock.calls.map((c) => c[0])).toEqual(['{"job":"purge-leads","dealer":"b","error":"failed"}']);
    log.mockRestore();
    error.mockRestore();
  });
});

describe("the 15-minute sync's dealers", () => {
  it("are those whose stock comes from a listing site, and demo dealers", () => {
    expect(syncsHere({ demo: false, profile: JSON.stringify({ stock: { source: "donedeal" } }) })).toBe(true);
    expect(syncsHere({ demo: false, profile: JSON.stringify({ stock: { source: "checkwork" } }) })).toBe(false);
    expect(syncsHere({ demo: false, profile: "{}" })).toBe(false);
    expect(syncsHere({ demo: false, profile: "not json" })).toBe(false);
    expect(syncsHere({ demo: true, profile: "{}" })).toBe(true);
  });
});

describe("a scheduled run's heartbeat", () => {
  afterEach(() => vi.unstubAllGlobals());
  const pings = () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response("OK"));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("pings the cron's check, or its /fail when anything failed", () => {
    expect(heartbeatUrl("https://hc-ping.com/key/", "morning", 0)).toBe("https://hc-ping.com/key/morning");
    expect(heartbeatUrl("https://hc-ping.com/key", "morning", 2)).toBe("https://hc-ping.com/key/morning/fail");
  });

  it("is pinged with the fail count, and the run then fails if any job did", async () => {
    const fetch = pings();
    await scheduledRun("https://hc-ping.com/key", "nightly", async () => 0);
    await expect(scheduledRun("https://hc-ping.com/key", "nightly", async () => 2)).rejects.toThrow("2 job run(s) failed");
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([
      ["https://hc-ping.com/key/nightly", "0 failed"],
      ["https://hc-ping.com/key/nightly/fail", "2 failed"],
    ]);
  });

  it("counts a run that throws (no CRON_KEY) as failed, and a ping that fails never hides the run's own result", async () => {
    const fetch = pings();
    fetch.mockRejectedValue(new Error("offline"));
    await expect(scheduledRun("https://hc-ping.com/key", "morning", async () => Promise.reject(new Error("CRON_KEY is not set")))).rejects.toThrow("CRON_KEY is not set");
    expect(fetch.mock.calls[0][0]).toBe("https://hc-ping.com/key/morning/fail");
    await scheduledRun("https://hc-ping.com/key", "morning", async () => 0);
  });

  it("is not pinged with no HEARTBEAT_URL", async () => {
    const fetch = pings();
    await scheduledRun(undefined, "morning", async () => 0);
    expect(fetch).not.toHaveBeenCalled();
  });
});

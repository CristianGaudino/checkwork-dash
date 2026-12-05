import { describe, expect, it, vi } from "vitest";

// worker.mjs's scheduled handler on the SQLite stand-in for D1 (src/test/sqlite-d1.ts): the nightly retention purges run for every dealer,
// a paused one too, the sign-in purge once for the directory, and the app jobs only for active dealers. OpenNext's worker is a stand-in (vitest.config.mts, src/test/open-next-worker.ts).
vi.mock("drizzle-orm/d1", () => import("@/test/sqlite-d1"));
const { drizzle, env } = await import("@/test/sqlite-d1");
const { dealers } = await import("@/lib/db/directory-schema");
const { eq } = await import("drizzle-orm");
const { fetched, paths } = await import("@/test/open-next-worker");
type Queued = { body: { cron: string; job: string; dealer: string } };
type Message = Queued & { attempts: number; ack(): void; retry(o?: { delaySeconds?: number }): void };
const worker = (await import("../worker.mjs")).default as { scheduled(c: { cron: string }, env: unknown, ctx: unknown): Promise<void>; queue(b: { queue: string; messages: Message[] }, env: unknown, ctx: unknown): Promise<void> };

// A message as the queue hands it over, recording what queue() did with it.
const message = (body: Queued["body"], attempts = 1) => {
  const m = { body, attempts, acked: false, retried: undefined as number | undefined, ack: () => void (m.acked = true), retry: (o?: { delaySeconds?: number }) => void (m.retried = o?.delaySeconds ?? 0) };
  return m;
};

describe("the Worker's scheduled jobs", () => {
  it("purge for every dealer, paused ones too, and run the app jobs for active dealers only", async () => {
    await drizzle("DIRECTORY").update(dealers).set({ status: "paused" }).where(eq(dealers.id, "test-motors"));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await worker.scheduled({ cron: "0 3 * * *" }, env, {});
    const ran = log.mock.calls.map(([l]) => JSON.parse(String(l)) as { job: string; dealer: string });
    for (const job of ["purge-leads", "purge-activity", "purge-counts", "anonymise-sales"]) expect(ran.filter((r) => r.job === job).map((r) => r.dealer).sort()).toEqual(["checkwork-motors", "test-motors"]);
    expect(ran.filter((r) => r.job === "purge-sign-in")).toEqual([{ job: "purge-sign-in", dealer: "directory", attempts: 0, sessions: 0, passkeys: 0, staff: 0 }]); // once, counts only
    await worker.scheduled({ cron: "0 7 * * *" }, { ...env, CRON_KEY: "k" }, {});
    expect([...new Set(fetched)]).toEqual(["checkwork-motors"]);
    expect(paths).toContain("/api/reminders?dealer=checkwork-motors"); // the buyers' NCT and service reminders, each morning, active dealers only (#171)
    log.mockRestore();
  });

  it("fail an app job run with no CRON_KEY, and tell the heartbeat", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response("OK"));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(worker.scheduled({ cron: "0 7 * * *" }, { ...env, HEARTBEAT_URL: "https://hc-ping.com/key" }, {})).rejects.toThrow("CRON_KEY is not set");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["https://hc-ping.com/key/morning/fail"]);
    await worker.scheduled({ cron: "17 3 * * *" }, { ...env, HEARTBEAT_URL: "https://hc-ping.com/key" }, {});
    expect(fetch.mock.calls.at(-1)?.[0]).toBe("https://hc-ping.com/key/nightly");
    vi.unstubAllGlobals();
  });

  it("call the 15-minute sync only for dealers it applies to", async () => {
    await drizzle("DIRECTORY").update(dealers).set({ status: "active" }).where(eq(dealers.id, "test-motors"));
    const synced = async () => {
      paths.length = 0;
      await worker.scheduled({ cron: "*/15 * * * *" }, { ...env, CRON_KEY: "k" }, {});
      return paths.filter((p) => p.startsWith("/api/donedeal/sync"));
    };
    expect(await synced()).toEqual(["/api/donedeal/sync?dealer=checkwork-motors"]); // the demo; test-motors keeps its stock here
    await drizzle("DIRECTORY").update(dealers).set({ profile: JSON.stringify({ stock: { source: "donedeal" } }) }).where(eq(dealers.id, "test-motors"));
    expect(await synced()).toEqual(["/api/donedeal/sync?dealer=checkwork-motors", "/api/donedeal/sync?dealer=test-motors"]); // by id
  });

  it("with the jobs queue, send one message per dealer and job instead of running them, and tell the heartbeat they were queued", async () => {
    const sent: Queued[][] = [];
    const JOBS = { sendBatch: vi.fn(async (b: Queued[]) => void sent.push(b)) };
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response("OK"));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "log").mockImplementation(() => {});
    paths.length = 0;
    await worker.scheduled({ cron: "0 7 * * *" }, { ...env, CRON_KEY: "k", JOBS, HEARTBEAT_URL: "https://hc-ping.com/key" }, {});
    expect(paths).toEqual([]); // nothing ran inline
    const dealersOf = (job: string) => sent.flat().filter((m) => m.body.job === job).map((m) => m.body.dealer);
    for (const job of ["follow-up-digest", "whatsapp-daily", "reminders"]) expect(dealersOf(job)).toEqual(["checkwork-motors", "test-motors"]); // active dealers only
    expect(sent.flat()[0].body.cron).toBe("0 7 * * *");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["https://hc-ping.com/key/morning"]);
    // The nightly purges still run here; nothing is queued for them.
    JOBS.sendBatch.mockClear();
    await worker.scheduled({ cron: "17 3 * * *" }, { ...env, JOBS }, {});
    expect(JOBS.sendBatch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("fail the run and tell the heartbeat when the messages cannot be sent", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response("OK"));
    vi.stubGlobal("fetch", fetch);
    const JOBS = { sendBatch: async () => Promise.reject(new Error("queue down")) };
    await expect(worker.scheduled({ cron: "*/15 * * * *" }, { ...env, CRON_KEY: "k", JOBS, HEARTBEAT_URL: "https://hc-ping.com/key" }, {})).rejects.toThrow("queue down");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["https://hc-ping.com/key/donedeal-sync/fail"]);
    vi.unstubAllGlobals();
  });

  it("run each queued message through the app job's route for its dealer, and ack it", async () => {
    paths.length = 0;
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const m = message({ cron: "0 7 * * *", job: "reminders", dealer: "test-motors" });
    await worker.queue({ queue: "checkwork-dev-jobs", messages: [m] }, { ...env, CRON_KEY: "k" }, {});
    expect(paths).toEqual(["/api/reminders?dealer=test-motors"]);
    expect([m.acked, m.retried]).toEqual([true, undefined]);
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0]))).toMatchObject({ job: "reminders", dealer: "test-motors", status: 200 });
    log.mockRestore();
    // With no CRON_KEY the route would answer 404 ("does not apply"): a failure instead, so it is retried and reported.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const keyless = message({ cron: "0 7 * * *", job: "reminders", dealer: "test-motors" });
    await worker.queue({ queue: "checkwork-dev-jobs", messages: [keyless] }, env, {});
    expect([keyless.acked, keyless.retried]).toEqual([false, 30]);
    error.mockRestore();
  });

  it("retry a failed message with backoff, telling the heartbeat on its first failure only, and log ids only", async () => {
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response("OK"));
    vi.stubGlobal("fetch", fetch);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const handler = (await import("@/test/open-next-worker")).default;
    const real = handler.fetch;
    handler.fetch = async () => new Response("pat@example.com", { status: 500 });
    const first = message({ cron: "0 7 * * *", job: "follow-up-digest", dealer: "test-motors" });
    const second = message({ cron: "0 7 * * *", job: "follow-up-digest", dealer: "test-motors" }, 2);
    await worker.queue({ queue: "checkwork-dev-jobs", messages: [first, second] }, { ...env, CRON_KEY: "k", HEARTBEAT_URL: "https://hc-ping.com/key" }, {});
    handler.fetch = real;
    expect([first.acked, first.retried, second.acked, second.retried]).toEqual([false, 30, false, 60]);
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.body])).toEqual([["https://hc-ping.com/key/morning/fail", "follow-up-digest test-motors failed"]]);
    expect(error.mock.calls.map(([l]) => JSON.parse(String(l)))).toEqual([
      { job: "follow-up-digest", dealer: "test-motors", error: "failed", attempt: 1 },
      { job: "follow-up-digest", dealer: "test-motors", error: "failed", attempt: 2 },
    ]);
    error.mockRestore();
    vi.unstubAllGlobals();
  });

  it("log a dead letter with its job and dealer only, tell the heartbeat, and ack it without running it", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response("OK"));
    vi.stubGlobal("fetch", fetch);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    paths.length = 0;
    const m = message({ cron: "*/15 * * * *", job: "donedeal-sync", dealer: "test-motors" }, 4);
    await worker.queue({ queue: "checkwork-dev-jobs-dlq", messages: [m] }, { ...env, CRON_KEY: "k", HEARTBEAT_URL: "https://hc-ping.com/key" }, {});
    expect([paths, m.acked]).toEqual([[], true]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["https://hc-ping.com/key/donedeal-sync/fail"]);
    expect(error.mock.calls.map(([l]) => JSON.parse(String(l)))).toEqual([{ job: "donedeal-sync", dealer: "test-motors", error: "gave up" }]);
    error.mockRestore();
    vi.unstubAllGlobals();
  });
});

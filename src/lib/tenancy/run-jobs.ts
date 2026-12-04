// One scheduled job for each dealer in turn (worker.mjs): each runs whatever the others do, so one dealer's failure (its database down, a
// bad record) never stops the next; the caller fails the run if any failed, so Cloudflare marks it failed and the next run tries again.
// Logs the job, the dealer's id and the counts `run` returns (null: nothing to say), never the error itself: a database error carries the
// values it was given, which may be a customer's. Relative imports only: worker.mjs bundles this outside Next's "@/" alias.
export async function runForDealers<D extends { id: string }>(dealers: D[], job: string, run: (dealer: D) => Promise<Record<string, unknown> | null>): Promise<number> {
  let failed = 0;
  for (const dealer of dealers) {
    try {
      const counts = await run(dealer);
      if (counts) console.log(JSON.stringify({ job, dealer: dealer.id, ...counts }));
    } catch {
      failed++;
      console.error(JSON.stringify({ job, dealer: dealer.id, error: "failed" }));
    }
  }
  return failed;
}

// The 15-minute sync's dealers, from their directory row, so the Worker does not call the app for a dealer it does nothing for: a dealer whose
// stock comes from a listing site, and a demo dealer (as syncRunsHere in src/lib/donedeal/sync.ts, which the route still checks). A profile
// that cannot be read is the default profile there, stock kept here.
export function syncsHere(d: { demo: boolean; profile: string }): boolean {
  if (d.demo) return true;
  try {
    return JSON.parse(d.profile)?.stock?.source === "donedeal";
  } catch {
    return false;
  }
}

// The dead-man's switch (README, "Monitoring"): the run's healthchecks.io check, by slug under the project's ping URL, "/fail" when
// anything failed.
export const heartbeatUrl = (base: string, slug: string, failed: number) => `${base.replace(/\/+$/, "")}/${slug}${failed ? "/fail" : ""}`;

// One ping to a cron's check (no HEARTBEAT_URL: none), `failed` as the body. Waits 5 seconds at most and never fails the caller.
export async function ping(heartbeat: string | undefined, slug: string, failed: number, body = `${failed} failed`): Promise<void> {
  if (heartbeat) await fetch(heartbeatUrl(heartbeat, slug, failed), { method: "POST", body, signal: AbortSignal.timeout(5000) }).catch(() => {});
}

// One scheduled run: `run` returns how many of its job runs failed, or throws (a throw counts as one). With a heartbeat set (HEARTBEAT_URL)
// its check is pinged either way, the fail count as the body. The ping waits 5 seconds at most and never fails the run. Then the run throws
// if anything failed, so Cloudflare marks it failed too.
export async function scheduledRun(heartbeat: string | undefined, slug: string, run: () => Promise<number>): Promise<void> {
  let failed = 1;
  try {
    failed = await run();
  } finally {
    await ping(heartbeat, slug, failed);
  }
  if (failed) throw new Error(`${failed} job run(s) failed`);
}

// The app jobs through the queue (#273): the scheduled run sends one message per dealer and job (worker.mjs), and each is run here in an
// invocation of its own, so one dealer's job no longer shares another's limits on D1 queries, CPU and time.
export type JobMessage = { cron: string; job: string; dealer: string };
type QueuedJob = { body: JobMessage; attempts: number; ack(): void; retry(o?: { delaySeconds?: number }): void };

// Waits before each retry: 30 seconds, then 1, then 2 minutes (wrangler.jsonc's max_retries).
export const retryDelay = (attempts: number) => 30 * 2 ** (attempts - 1);

// A batch from the jobs queue or its dead letter queue (its name ends "-dlq"). A job that works is acked and logged as runForDealers logs
// it. One that fails is logged (job and dealer id only, never the error) and retried with backoff; its first failure calls `failed`, which
// tells the heartbeat, so a retry that later finds nothing left to do (an email that did not go is marked sent) never hides it. A message
// whose retries ran out, or whose invocation died, lands in the dead letter queue: logged, `failed` again, and acked.
export async function consumeJobs(batch: { queue: string; messages: readonly QueuedJob[] }, run: (m: JobMessage) => Promise<Record<string, unknown> | null>, failed: (m: JobMessage) => Promise<void>): Promise<void> {
  const dead = batch.queue.endsWith("-dlq");
  for (const msg of batch.messages) {
    const { job, dealer } = msg.body;
    if (dead) {
      console.error(JSON.stringify({ job, dealer, error: "gave up" }));
      await failed(msg.body);
      msg.ack();
      continue;
    }
    try {
      const counts = await run(msg.body);
      if (counts) console.log(JSON.stringify({ job, dealer, ...counts }));
      msg.ack();
    } catch {
      console.error(JSON.stringify({ job, dealer, error: "failed", attempt: msg.attempts }));
      if (msg.attempts === 1) await failed(msg.body);
      msg.retry({ delaySeconds: retryDelay(msg.attempts) });
    }
  }
}

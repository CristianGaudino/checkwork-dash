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

// One scheduled run: `run` returns how many of its job runs failed, or throws (a throw counts as one). With a heartbeat set (HEARTBEAT_URL)
// its check is pinged either way, the fail count as the body. The ping waits 5 seconds at most and never fails the run. Then the run throws
// if anything failed, so Cloudflare marks it failed too.
export async function scheduledRun(heartbeat: string | undefined, slug: string, run: () => Promise<number>): Promise<void> {
  let failed = 1;
  try {
    failed = await run();
  } finally {
    if (heartbeat) await fetch(heartbeatUrl(heartbeat, slug, failed), { method: "POST", body: `${failed} failed`, signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
  if (failed) throw new Error(`${failed} job run(s) failed`);
}

import "server-only";
import { defineCollection } from "./docs";

// What the scheduled jobs remember between runs, in the dealer's own store, one record per job, overwritten so it never grows: what a
// sending job last sent (`done`: the day or month, `to`: who got it), so a re-run never sends it twice (#273), and a lease (`until`), so two
// runs of one job never work at once.
export type JobState = { id: string; done?: string; to?: string[]; until?: number };
export const jobState = defineCollection<JobState>("job-state", () => []);

// Takes the job's lease for `ms` unless another run holds one that has not run out. Returns the lease's end, to hand back to releaseLease,
// or 0 when another run has it. update() writes only if nobody wrote the record since it read it, so of two runs at once one gets it; a
// second clash means the other run is taking it. A job's first run makes the record from a blank, under the same rule.
export async function takeLease(id: string, now: number, ms: number): Promise<number> {
  let got = 0;
  try {
    await jobState.update(id, (cur) => {
      got = (cur.until ?? 0) > now ? 0 : now + ms;
      return got ? { ...cur, until: got } : cur;
    }, { id, until: 0 });
  } catch {
    got = 0;
  }
  return got;
}

// Ends the lease taken at `until`, unless it ran out and another run holds it now. Never fails the job: a lease not ended runs out.
export async function releaseLease(id: string, until: number): Promise<void> {
  await jobState.update(id, (cur) => (cur.until === until ? { ...cur, until: 0 } : cur)).catch(() => {});
}

// A sending job's claim on one send (`who`: a person, or the whole send) for `key` (the Irish day or the month), taken before it sends:
// of two runs at once only one wins, and nothing is written after the send, so a failed write can never send it twice (#312). The claims
// are the sent marker (`done`, `to`), reset when the key moves on. False when another run has it or it went. A store error throws.
export async function claimSend(id: string, key: string, who: string): Promise<boolean> {
  let won = false;
  await jobState.update(id, (cur) => {
    const to = cur.done === key ? (cur.to ?? []) : [];
    won = !to.includes(who);
    return won ? { ...cur, done: key, to: [...to, who] } : cur;
  }, { id });
  return won;
}

// Gives a claim back when its send failed, so a retry sends it. Never throws.
// shortcut: a claim not given back (the store down too, or the run dying mid-send) means that send is missed for the key; add a time on the
// claim if a missed email ever matters more than a doubled one.
export async function releaseSend(id: string, key: string, who: string): Promise<void> {
  await jobState.update(id, (cur) => (cur.done === key ? { ...cur, to: (cur.to ?? []).filter((t) => t !== who) } : cur)).catch(() => {});
}

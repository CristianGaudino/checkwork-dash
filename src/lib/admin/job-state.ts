import "server-only";
import { defineCollection } from "./docs";

// What the scheduled jobs remember between runs, in the dealer's own store, one record per job, overwritten so it never grows: what a
// sending job last sent (`done`: the day or month, `to`: who got it), so a re-run never sends it twice (#273), and a lease (`until`), so two
// runs of one job never work at once.
export type JobState = { id: string; done?: string; to?: string[]; until?: number };
export const jobState = defineCollection<JobState>("job-state", () => []);

// Takes the job's lease for `ms` unless another run holds one that has not run out. Returns the lease's end, to hand back to releaseLease,
// or 0 when another run has it. update() writes only if nobody wrote the record since it read it, so of two runs at once one gets it; a
// second clash means the other run is taking it.
// shortcut: the record's very first write is a plain put, so two runs at the job's first ever moment could both get it; harmless once.
export async function takeLease(id: string, now: number, ms: number): Promise<number> {
  if (!(await jobState.get(id))) await jobState.put({ id, until: 0 });
  let got = 0;
  try {
    await jobState.update(id, (cur) => {
      got = (cur.until ?? 0) > now ? 0 : now + ms;
      return got ? { ...cur, until: got } : cur;
    });
  } catch {
    got = 0;
  }
  return got;
}

// Ends the lease taken at `until`, unless it ran out and another run holds it now. Never fails the job: a lease not ended runs out.
export async function releaseLease(id: string, until: number): Promise<void> {
  await jobState.update(id, (cur) => (cur.until === until ? { ...cur, until: 0 } : cur)).catch(() => {});
}

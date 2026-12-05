import "server-only";
import { getSettings, leaderEmails } from "@/lib/admin/collections";
import { dublinDay, fmtNum } from "@/lib/admin/format";
import { monthLabel } from "@/lib/admin/reports";
import { claimSend, jobState, releaseSend } from "@/lib/admin/job-state";
import { sendTo } from "@/lib/leads/mail";
import { appUrl } from "@/lib/site";
import { currentDealer } from "@/lib/tenancy/current";
import { reviewPlace } from "@/lib/admin/review-ask";
import { loadReportData } from "./load";
import { advice, compare, fmtWait, monthBefore, monthRange, summarise } from "./monthly";

// The email on the 1st (worker.mjs, /api/reports/monthly): last month's figures to the owners and managers. Counts only, never a customer.
// Once a month: a re-run after it went sends nothing. `notSent` (some or all did not go) makes the job count as failed (src/lib/tenancy/jobs.ts).
export async function sendMonthlyReport(now = Date.now()): Promise<{ month: string; sent: number; notSent?: number }> {
  const month = monthBefore(dublinDay(now).slice(0, 7));
  const mark = await jobState.get("monthly-report");
  if (mark?.done === month && mark.to?.length !== 0) return { month, sent: 0 }; // went, or claimed (no `to`: marked before claims, #312)
  const { team } = await getSettings();
  const to = leaderEmails(team);
  if (!to.length) return { month, sent: 0 };
  const [data, { name, profile }, place] = await Promise.all([loadReportData(), currentDealer(), reviewPlace()]);
  const at = (m: string) => summarise(data, monthRange(m).from, monthRange(m).to, now, profile);
  const oldDays = profile.rules.oldStockDays;
  const s = at(month);
  const p = at(monthBefore(month));
  const text = [
    `${monthLabel(month)} on ${name}`,
    "",
    `Leads: ${fmtNum(s.leads.total)} (${compare(s.leads.total, p.leads.total)}), ${fmtNum(s.leads.outOfHours)} out of hours`,
    `First reply, median: ${fmtWait(s.replies.medianInHoursMin)} in hours, ${fmtWait(s.replies.medianOutOfHoursMin)} out of hours; ${fmtNum(s.replies.none)} with no reply in 24 hours`,
    `Cars: ${fmtNum(s.stock.added)} added, ${fmtNum(s.stock.sold)} sold, ${fmtNum(s.stock.oldStock)} for sale ${oldDays} days or more`,
    // Only with Google reviews connected, as the page: with none coming in, "0 new" would read as a bad month.
    ...(place ? [`Reviews: ${fmtNum(s.reviews.count)} new`] : []),
    "",
    advice(s, oldDays),
    "",
    `The full report: ${appUrl()}/results?month=${month}`,
  ].join("\n");
  // Claimed before it goes (claimSend): two runs at once send it once. Some addresses failing still counts as sent, as before.
  let mine = false;
  try {
    if (!(mine = await claimSend("monthly-report", month, "leaders"))) return { month, sent: 0 };
    const { sent, failed } = await sendTo(to, { subject: `${name}: your report for ${monthLabel(month)}`, text });
    return { month, sent, ...(failed && { notSent: failed }) };
  } catch {
    if (mine) await releaseSend("monthly-report", month, "leaders");
    console.error(JSON.stringify({ job: "monthly-report", error: "the email did not go" }));
    return { month, sent: 0, notSent: to.length };
  }
}

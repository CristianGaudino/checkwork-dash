import { Panel } from "@/components/admin/kit";
import { activityFor } from "@/lib/admin/activity";
import { fmtDateTime } from "@/lib/admin/format";

const SHOWN = 5;

// The lead's history (#298): what the team did on it, from Activity (status moves, who has it, notes added or changed, follow-ups, their
// car), newest first, then when it came in. Activity keeps no customer words, so neither does this. The newest few, the rest folded.
export async function LeadHistory({ id, came, me }: { id: string; came: { at: number; from: string }; me: string }) {
  const rows = [...(await activityFor("lead", id)).map((e) => ({ key: e.id, what: e.summary, who: e.actor === me ? "You" : e.actor, at: e.at })), { key: "came", what: `Came in: ${came.from}`, who: "", at: came.at }];
  const item = (r: (typeof rows)[number]) => (
    <li key={r.key} className="flex flex-col gap-0.5 py-2.5 first:pt-0 last:pb-0">
      <span className="text-body">{r.what}</span>
      <span className="text-meta text-text-2">{[r.who, fmtDateTime(r.at)].filter(Boolean).join(" · ")}</span>
    </li>
  );
  return (
    <Panel title="History">
      <ul className="flex flex-col divide-y divide-hairline">{rows.slice(0, SHOWN).map(item)}</ul>
      {rows.length > SHOWN && (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center text-meta font-semibold text-accent-text [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Show all {rows.length}</span>
            <span className="hidden group-open:inline">Show fewer</span>
          </summary>
          <ul className="flex flex-col divide-y divide-hairline border-t border-hairline pt-2.5">{rows.slice(SHOWN).map(item)}</ul>
        </details>
      )}
    </Panel>
  );
}

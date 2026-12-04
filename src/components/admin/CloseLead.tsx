"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Dialog } from "./Dialog";
import { useAct } from "./ActSelect";
import { BUSY } from "./ActButton";
import { CheckIcon } from "@/components/stock/icons";
import { CLOSE_REASONS, LOST_REASONS } from "@/lib/admin/lead-reasons";
import type { Lead } from "@/lib/admin/collections";
import { setStatusAction } from "@/app/leads/actions";

const row = `flex min-h-11 w-full items-center gap-3 rounded-control px-2 text-left text-body hover:bg-hairline ${BUSY}`;

// Close lead (#298): the one way a lead ends, asking how in one list. Won; Lost, with why (LOST_REASONS, counted in Results); or Not a sale,
// with why (CLOSE_REASONS: no sale won or lost). One tap saves and closes it, with Undo in the toast (the status and follow-up day it had).
// The dialog sits in the page's body, so the button works from a row's menu (RowMenu) too. Each choice's name ("Won: …", "Lost: Price, …",
// "Close: Duplicate, …") is what HeldTasks reads to show the row as it became. `sale`: Record sale for the car they asked about, which marks
// the lead won with the sale.
export function CloseLead({ lead, className, sale }: { lead: Pick<Lead, "id" | "name" | "status" | "followUpOn">; className: string; sale?: string }) {
  const [open, setOpen] = useState<boolean>();
  const [pending, run] = useAct();
  const back = (to: string) => ({ status: lead.status, from: to, ...(lead.followUpOn && { on: lead.followUpOn }) });
  const choose = (status: "won" | "lost" | "closed", reason: string | undefined, done: string) =>
    run(setStatusAction.bind(null, lead.id), { status, from: lead.status, ...(reason && { reason }) }, `${lead.name}: ${done}`, back(status), { ok: () => setOpen(false) });
  const group = (title: string, hint: string | undefined, items: React.ReactNode) => (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="text-meta font-semibold">{title}</h3>
      {hint && <p className="text-meta text-text-2">{hint}</p>}
      <ul className="-mx-2 flex flex-col">{items}</ul>
    </section>
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Close lead: ${lead.name}`} className={className}>
        <CheckIcon aria-hidden="true" className="size-4 shrink-0" />
        Close lead
      </button>
      {open !== undefined &&
        createPortal(
          // Stopped here: React passes cancel and close up its own tree, through the portal, to a dialog this one was opened from.
          <div className="contents" {...{ onCancel: (e: React.SyntheticEvent) => e.stopPropagation(), onClose: (e: React.SyntheticEvent) => e.stopPropagation() }}>
            <Dialog open={open} onClose={() => setOpen(false)} title="Close lead" text={`How did it end with ${lead.name}?`}>
              <div aria-busy={pending || undefined} className="flex flex-col gap-5">
                {group(
                  "They bought",
                  undefined,
                  <>
                    <li>
                      <button type="button" disabled={pending} aria-label={`Won: ${lead.name}`} onClick={() => choose("won", undefined, "Won")} className={`${row} font-medium`}>
                        Won
                      </button>
                    </li>
                    {sale && (
                      <li>
                        <Link href={sale} className={`${row} text-accent-text`}>
                          Record the sale
                        </Link>
                      </li>
                    )}
                  </>,
                )}
                {group(
                  "Lost, because",
                  undefined,
                  LOST_REASONS.map((r) => (
                    <li key={r}>
                      <button type="button" disabled={pending} aria-label={`Lost: ${r}, ${lead.name}`} onClick={() => choose("lost", r, `Lost, ${r.toLowerCase()}`)} className={row}>
                        {r}
                      </button>
                    </li>
                  )),
                )}
                {group(
                  "Not a sale",
                  "Not counted as a lost sale.",
                  CLOSE_REASONS.map((r) => (
                    <li key={r}>
                      <button type="button" disabled={pending} aria-label={`Close: ${r}, ${lead.name}`} onClick={() => choose("closed", r, `Closed, ${r.toLowerCase()}`)} className={row}>
                        {r}
                      </button>
                    </li>
                  )),
                )}
              </div>
            </Dialog>
          </div>,
          document.body,
        )}
    </>
  );
}

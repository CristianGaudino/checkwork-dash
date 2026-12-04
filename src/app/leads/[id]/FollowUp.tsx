"use client";

import { useRef, useState } from "react";
import { Badge, Field, FormActions, adminButton, adminButtonQuiet, adminInput, rowButton, rowDanger } from "@/components/admin/kit";
import { Dialog, DialogCancel } from "@/components/admin/Dialog";
import { useAct } from "@/components/admin/ActSelect";
import { BUSY } from "@/components/admin/ActButton";
import { CalendarIcon, PencilIcon } from "@/components/stock/icons";
import { addDays, fmtDay } from "@/lib/admin/format";

const QUICK = [[1, "Tomorrow"], [3, "In 3 days"], [7, "Next week"]] as const;
const day = (iso: string) => `${fmtDay(iso, "weekday")} ${fmtDay(iso, "day")} ${fmtDay(iso, "month")}`; // Tue 25 Nov

// The day to get back to them (#134), read first: the day set (and its time, if one was) with Edit, or Schedule follow-up. Both open the
// scheduler in the house dialog, as HubSpot's and Pipedrive's "schedule an activity" do, so it stays one line in Next step on a phone: the
// usual choices first (Gmail's snooze list: a name and its day), then a day of their own with Set, and an optional time that goes with
// either (#298). Every choice saves at once and closes, with Undo in the toast (`back`); Clear when one is set.
export function FollowUp({ action, on, at, today, due, back }: { action: (data: FormData) => Promise<unknown>; on?: string; at?: string; today: string; due: boolean; back?: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const [pending, run] = useAct();
  const time = useRef<HTMLInputElement>(null);
  // The time box goes with every choice: blank is none.
  const save = (set: Record<string, string>, done: string) => {
    const t = time.current?.value ?? "";
    run(action, { ...set, ...(t && { at: t }) }, `${done}${t ? ` at ${t}` : ""}`, back, { ok: () => setOpen(false) });
  };
  return (
    <div role="group" aria-labelledby="follow-up" className="flex flex-col gap-1">
      <p id="follow-up" className="text-meta font-semibold">
        Follow up
      </p>
      {on ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex flex-wrap items-center gap-2 text-body">
            <CalendarIcon aria-hidden="true" className="size-5 shrink-0 text-text-2" />
            <span className="font-semibold">
              {on === today ? "Today" : day(on)}
              {at && <span className="tabular-nums">, {at}</span>}
            </span>
            {due && on !== today && <Badge tone="warn">Overdue</Badge>}
          </p>
          <button type="button" onClick={() => setOpen(true)} className={`${rowButton} -mx-3`}>
            <PencilIcon aria-hidden="true" className="size-4 shrink-0" />
            Edit
            <span className="sr-only"> the follow-up</span>
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={`${adminButtonQuiet} w-full sm:w-fit`}>
          <CalendarIcon aria-hidden="true" className="size-4 shrink-0" />
          Schedule follow-up
        </button>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={on ? "Change the follow-up" : "Schedule follow-up"}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const v = String(new FormData(e.currentTarget).get("on") ?? "");
            if (v) save({ on: v }, `Follow up ${v === today ? "today" : day(v)}`);
          }}
        >
          <ul aria-label="Choose" className="-mx-2 flex flex-col">
            {QUICK.map(([n, label]) => (
              <li key={n}>
                <button type="button" disabled={pending} onClick={() => save({ in: String(n) }, `Follow up ${label.toLowerCase()}`)} className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-control px-2 text-body hover:bg-hairline ${BUSY}`}>
                  <span className="font-medium">{label}</span>
                  <span className="text-text-2 tabular-nums">{day(addDays(today, n))}</span>
                </button>
              </li>
            ))}
          </ul>
          {/* A day of their own, set as the quick choices are: one press. */}
          <div className="flex items-end gap-2">
            <Field label="Or a day" className="min-w-0 flex-1">
              <input type="date" name="on" min={today} max={addDays(today, 366)} defaultValue={on ?? ""} required className={`${adminInput} w-full`} />
            </Field>
            <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>
              Set
            </button>
          </div>
          <Field label="Time (optional)">
            <input ref={time} type="time" name="at" defaultValue={at ?? ""} step={900} className={`${adminInput} w-full sm:w-40`} />
          </Field>
          {on && (
            <FormActions>
              <button type="button" disabled={pending} aria-busy={pending || undefined} onClick={() => run(action, { clear: "1" }, "Follow-up cleared", back, { ok: () => setOpen(false) })} className={`${rowDanger} mr-auto ${BUSY}`}>
                Clear
              </button>
              <DialogCancel />
            </FormActions>
          )}
        </form>
      </Dialog>
    </div>
  );
}

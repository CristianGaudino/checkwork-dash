"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Dialog, DialogCancel } from "./Dialog";
import { useAct } from "./ActSelect";
import { BUSY } from "./ActButton";
import { Field, FormActions, adminButton, adminInput } from "./kit";
import { PersonPicker } from "./PersonPicker";
import { driveStepAction } from "@/app/test-drives/actions";
import { DRIVE_LIMITS, DRIVE_OUTCOMES, DRIVE_OUTCOME_LABELS, parseDriveOutcome } from "@/lib/admin/drives";

// Said wherever a booking is confirmed: the dashboard sends the customer nothing.
export const notTold = (name: string) => `${name} isn't told. Call or message them to let them know.`;

const FOLLOW = [["", "No"], ["1", "Tomorrow"], ["3", "In 3 days"], ["7", "Next week"]] as const;
const radio = "size-5 shrink-0 accent-accent";
const choice = "flex min-h-11 items-center gap-3 text-body";

// A step that asks first, in the house dialog: Confirm when nobody takes them out yet (who will, and that the customer is not told), and
// Mark done (how it went if they pick one, a note, and a follow-up on their lead when they have an open one: `lead`). Saved with Undo in the toast, which
// puts the status back. Made in the page's body on the first press, so it opens from a row's menu too (RowMenu closes as it is pressed).
export function DriveStepDialog({ drive, to, label, className, team = [], me, lead = false }: { drive: { id: string; name: string; status: string }; to: "confirmed" | "completed"; label: string; className: string; team?: readonly string[]; me?: string; lead?: boolean }) {
  const [open, setOpen] = useState<boolean>();
  const [pending, run] = useAct();
  const done = to === "completed";
  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const set = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)]));
    const how = parseDriveOutcome(set.outcome);
    const toast = `${drive.name}: ${!done ? "Confirmed" : how ? DRIVE_OUTCOME_LABELS[how] : "Completed"}`;
    const back = { status: drive.status, from: to, ...(!done && { assignedTo: "" }) };
    run(driveStepAction.bind(null, drive.id), { ...set, status: to, from: drive.status }, toast, back, { ok: () => setOpen(false) });
  };
  return (
    <>
      <button type="button" aria-label={`${label}: ${drive.name}`} disabled={pending} aria-busy={pending || undefined} onClick={() => setOpen(true)} className={`${className} ${BUSY}`}>
        {label}
      </button>
      {open !== undefined &&
        createPortal(
          <Dialog open={open} onClose={() => setOpen(false)} title={done ? `How did ${drive.name}'s test drive go?` : `Confirm ${drive.name}'s test drive`} text={done ? undefined : notTold(drive.name)}>
            <form onSubmit={save} className="flex flex-col gap-4">
              {done ? (
                <>
                  <fieldset className="flex flex-col">
                    <legend className="text-meta font-semibold">How it went (optional)</legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 sm:gap-x-4">
                      {DRIVE_OUTCOMES.map((o, i) => (
                        <label key={o} className={choice}>
                          <input type="radio" name="outcome" value={o} data-autofocus={i === 0 || undefined} className={radio} />
                          {DRIVE_OUTCOME_LABELS[o]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <Field label="Note (optional)">
                    <input name="note" maxLength={DRIVE_LIMITS.notes} autoComplete="off" className={adminInput} />
                  </Field>
                  {lead && (
                    <fieldset className="flex flex-col">
                      <legend className="text-meta font-semibold">Follow up on their lead</legend>
                      <div className="grid grid-cols-2 sm:grid-cols-4 sm:gap-x-4">
                        {FOLLOW.map(([v, l]) => (
                          <label key={v} className={choice}>
                            <input type="radio" name="in" value={v} defaultChecked={!v} className={radio} />
                            {l}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </>
              ) : (
                <Field label="Who takes them out">
                  <PersonPicker label="Who takes them out" team={team} value={me && team.includes(me) ? me : ""} me={me} />
                </Field>
              )}
              <FormActions>
                <DialogCancel />
                <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>
                  {done ? "Mark done" : "Confirm"}
                </button>
              </FormActions>
            </form>
          </Dialog>,
          document.body,
        )}
    </>
  );
}

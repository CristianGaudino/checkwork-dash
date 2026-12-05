"use client";

import { useState } from "react";
import { Field, FormActions, Panel, adminButton, adminInput, rowButton, rowDanger } from "@/components/admin/kit";
import { Dialog, DialogCancel } from "@/components/admin/Dialog";
import { useAct } from "@/components/admin/ActSelect";
import { ActButton, BUSY, formOf } from "@/components/admin/ActButton";
import { RowMenu } from "@/components/admin/RowMenu";
import { PlusIcon } from "@/components/stock/icons";
import { fmtDateTime } from "@/lib/admin/format";
import { NOTE_MAX, mayChangeNote } from "@/lib/admin/note-max";
import type { Note } from "@/lib/admin/notes";

type Act = (data: FormData) => Promise<unknown>;

// The notes on a record (#138), read first: newest first, each with who and when ("You" for the signed-in person, `me`; WhatsApp for the
// replies the bot wrote; an older note kept no author). Add note opens the editor in the house dialog, so no empty box sits open on the
// page. With `edit` and `remove` (#298), a note's More has Edit (the same dialog) and Delete (asked first), for anyone on the team on a
// note a person wrote, and on the site's own notes too when `manage` (an owner or manager), as the server checks (mayChangeNote). Used by leads, claims and customers.
export function Notes({ notes, action, edit, remove, me = "", manage = false, className }: { notes: Note[]; action: Act; edit?: Act; remove?: Act; me?: string; manage?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Note>(); // kept while the dialog slides away, so its title holds
  const [pending, run] = useAct();
  const show = (n?: Note) => (setEditing(n), setOpen(true));
  return (
    <Panel
      title="Notes"
      className={className}
      action={
        <button type="button" onClick={() => show()} className={rowButton}>
          <PlusIcon aria-hidden="true" className="size-4 shrink-0" />
          Add note
        </button>
      }
    >
      {notes.length === 0 ? (
        <p className="text-body text-text-2">No notes yet.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-hairline">
          {[...notes].sort((a, b) => b.at - a.at).map((n) => (
            <li key={n.at} className="flex items-start gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="whitespace-pre-line text-body [overflow-wrap:anywhere]">{n.text}</span>
                <span className="text-meta text-text-2">
                  {n.by ? `${n.by === me ? "You" : n.by} · ` : n.auto ? "From WhatsApp · " : ""}
                  {fmtDateTime(n.at)}
                  {n.edited && " · Edited"}
                </span>
              </div>
              {edit && remove && mayChangeNote(n, me, manage) && (
                <RowMenu label={`More for the note from ${fmtDateTime(n.at)}`}>
                  <button type="button" onClick={() => show(n)} className={rowButton}>
                    Edit
                  </button>
                  <ActButton act={() => remove(formOf({ at: String(n.at) }))} done="Note deleted" confirm={{ title: "Delete this note?", text: "It can't be brought back.", yes: "Delete" }} className={rowDanger}>
                    Delete
                  </ActButton>
                </RowMenu>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={editing ? "Edit the note" : "Add a note"}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const note = String(new FormData(e.currentTarget).get("note") ?? "").trim();
            if (!note) return;
            if (editing && note === editing.text) setOpen(false); // nothing changed: nothing to save
            else if (editing && edit) run(edit, { at: String(editing.at), note }, "Note saved", undefined, { ok: () => setOpen(false) });
            else run(action, { note }, "Note added", undefined, { ok: () => setOpen(false) });
          }}
        >
          <Field label="Note">
            <textarea name="note" rows={5} maxLength={NOTE_MAX} required defaultValue={editing?.text} data-autofocus className={`${adminInput} h-auto w-full py-2`} />
          </Field>
          <FormActions>
            <DialogCancel />
            <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>
              {editing ? (pending ? "Saving" : "Save") : pending ? "Adding" : "Add note"}
            </button>
          </FormActions>
        </form>
      </Dialog>
    </Panel>
  );
}

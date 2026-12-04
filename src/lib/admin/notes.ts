import { can, currentMember } from "@/lib/permissions";
import { NOTE_MAX, mayChangeNote } from "./note-max";

// A note on a lead, order, claim or customer, and the one way it is added. `by` is the team member who wrote it; the site's own notes have `auto`.
export type Note = { at: number; text: string; by?: string; auto?: true; edited?: number }; // edited: when it was last changed
type Noted = { notes?: Note[] }; // a customer from before notes has none

// Adds the form's note through the store's safe read-modify-write, signed with who added it. Undefined when there is no note or the record
// is gone, so the caller logs nothing. The caller checks staff first, and logs the activity without the note's text.
export async function appendNote<T extends Noted>(store: { update(id: string, fn: (doc: T) => T | Promise<T>): Promise<T | undefined> }, id: string, data: FormData): Promise<T | undefined> {
  const text = String(data.get("note") ?? "").trim().slice(0, NOTE_MAX);
  if (!text) return;
  const by = (await currentMember()).name || undefined;
  return store.update(id, (d) => ({ ...d, notes: [...(d.notes ?? []), { at: Date.now(), text, ...(by && { by }) }] }));
}

type Store<T> = { update(id: string, fn: (doc: T) => T | Promise<T>): Promise<T | undefined> };
// Edits (with `note`) or deletes (without) the note posted as `at`, through the store's safe read-modify-write, once mayChangeNote allows
// it. The record when it changed, else undefined, so the caller logs nothing. The caller checks staff first, and logs without the text.
export async function changeNote<T extends Noted>(store: Store<T>, id: string, data: FormData, remove = false): Promise<T | undefined> {
  const at = Number(data.get("at"));
  const text = String(data.get("note") ?? "").trim().slice(0, NOTE_MAX);
  if (!Number.isFinite(at) || (!remove && !text)) return;
  const [me, manage] = await Promise.all([currentMember(), can("settings")]);
  let changed = false;
  const doc = await store.update(id, (d) => {
    const notes = d.notes ?? [];
    const n = notes.find((x) => x.at === at);
    if (!n || !mayChangeNote(n, me.name, manage) || (!remove && n.text === text)) return d;
    changed = true;
    return { ...d, notes: remove ? notes.filter((x) => x !== n) : notes.map((x) => (x === n ? { ...x, text, edited: Date.now() } : x)) };
  });
  return changed ? doc : undefined;
}

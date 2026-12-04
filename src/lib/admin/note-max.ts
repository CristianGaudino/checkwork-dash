// The longest note the box takes, and who may change a note. Apart from src/lib/admin/notes.ts, which is server-only, so the client's note
// editor can read them.
export const NOTE_MAX = 500;

// Who may change or delete a note (#298): the person who wrote it, or an owner or manager (they look after the record), who alone may
// remove a note the site wrote. `me`: the signed-in person's name; `manage`: they are an owner or manager.
export const mayChangeNote = (n: { by?: string }, me: string, manage: boolean) => manage || (Boolean(me) && n.by === me);


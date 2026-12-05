// The longest note the box takes, and who may change a note. Apart from src/lib/admin/notes.ts, which is server-only, so the client's note
// editor can read them.
export const NOTE_MAX = 500;

// Who may change or delete a note (#305): anyone on the team, on any lead, claim or customer they can see, whoever wrote it (Activity
// names who did). A note with no writer (the site's own, or one from before notes were signed) only an owner or manager. `me`: the
// signed-in person's name (empty for nobody); `manage`: they are an owner or manager.
export const mayChangeNote = (n: { by?: string }, me: string, manage: boolean) => manage || (Boolean(me) && Boolean(n.by));


import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
beforeEach(() => {
  vi.stubEnv("APP_ENV", "demo");
  vi.stubEnv("UNSUBSCRIBE_SECRET", "unit-secret");
});
const { addCustomerNoteAction, deleteCustomerNoteAction, editCustomerNoteAction, saveCustomerAction, stopContactAction } = await import("./actions");
const { customersStore } = await import("@/lib/admin/collections");
const { listActivity } = await import("@/lib/admin/activity");

const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
const save = (id: string, o: Record<string, string>) => saveCustomerAction(id, undefined, form(o));
const lastLines = async (n: number) => (await listActivity({ area: "customers" }, 1, n)).rows.map((r) => [r.summary, r.refKind, r.refId]);
const put = (id: string, email: string, phone: string, marketingConsent = false) => customersStore.put({ id, name: "Pat Test", email, phone, source: "Walk-in", marketingConsent, createdAt: 0, lastContactAt: 0 });

describe("changing a customer (#302)", () => {
  it("saves the email, phone and consent, and logs what changed, never the values", async () => {
    await put("cust-edit-1", "pat@example.com", "087 111 2222");
    expect(await save("cust-edit-1", { email: " Pat.New@Example.com ", phone: "087 333 4444", marketingConsent: "on" })).toMatchObject({ saved: expect.any(Number) });
    expect(await customersStore.get("cust-edit-1")).toMatchObject({ email: "pat.new@example.com", phone: "087 333 4444", marketingConsent: true });
    const lines = await lastLines(2);
    expect(lines).toEqual(expect.arrayContaining([["Changed the customer's email and phone", "customer", "cust-edit-1"], ["Recorded that the customer agreed to marketing", "customer", "cust-edit-1"]]));
    expect(JSON.stringify(lines)).not.toMatch(/pat|087/i);
    // Consent off is one tick, logged as such; nothing else changed, so no details line.
    await save("cust-edit-1", { email: "pat.new@example.com", phone: "087 333 4444" });
    expect((await customersStore.get("cust-edit-1"))?.marketingConsent).toBe(false);
    expect((await lastLines(1))[0][0]).toBe("Recorded that the customer wants no marketing");
  });

  it("refuses a bad email or phone, and keeps at least one way to reach them", async () => {
    await put("cust-edit-2", "sam@example.com", "");
    expect((await save("cust-edit-2", { email: "not an email", phone: "" }))?.errors?.email).toBeTruthy();
    expect((await save("cust-edit-2", { email: "", phone: "abc" }))?.errors?.phone).toMatch(/phone number/);
    expect((await save("cust-edit-2", { email: "", phone: "" }))?.errors?.phone).toBe("Add a phone number or an email.");
    expect((await save("cust-gone", { email: "x@example.com", phone: "" }))?.errors?.email).toMatch(/no longer on file/);
    expect((await customersStore.get("cust-edit-2"))?.email).toBe("sam@example.com"); // nothing saved
  });

  it("never turns marketing on for someone on the do-not-contact list, by their old or new details", async () => {
    await put("cust-edit-3", "stop@example.com", "087 555 6666", true);
    await stopContactAction("cust-edit-3");
    expect((await customersStore.get("cust-edit-3"))?.marketingConsent).toBe(false);
    // Their own details: refused, with the reason, and nothing saved.
    const r = await save("cust-edit-3", { email: "stop@example.com", phone: "087 555 6666", marketingConsent: "on" });
    expect(r?.errors?.marketingConsent).toMatch(/asked not to be contacted/);
    // A new email does not get round it: the old one is still theirs on the list.
    expect((await save("cust-edit-3", { email: "fresh@example.com", phone: "", marketingConsent: "on" }))?.errors?.marketingConsent).toBeTruthy();
    expect((await customersStore.get("cust-edit-3"))?.marketingConsent).toBe(false);
    // Another customer given a stopped phone is refused too; without consent their details save.
    await put("cust-edit-4", "other@example.com", "");
    expect((await save("cust-edit-4", { email: "other@example.com", phone: "+353 87 555 6666", marketingConsent: "on" }))?.errors?.marketingConsent).toBeTruthy();
    expect(await save("cust-edit-4", { email: "other@example.com", phone: "087 555 6666" })).toMatchObject({ saved: expect.any(Number) });
  });
});

describe("notes on a customer (#302)", () => {
  it("adds a note with who wrote it, logs it without the text, and starts a list on a record from before notes", async () => {
    await put("cust-note-1", "n@example.com", "");
    expect((await customersStore.get("cust-note-1"))?.notes).toBeUndefined();
    await addCustomerNoteAction("cust-note-1", form({ note: "  Wants a 7 seater by March  " }));
    const notes = (await customersStore.get("cust-note-1"))?.notes ?? [];
    expect(notes.map((n) => n.text)).toEqual(["Wants a 7 seater by March"]);
    expect((await lastLines(1))[0]).toEqual(["Added a note to the customer", "customer", "cust-note-1"]);
    await addCustomerNoteAction("cust-note-1", form({ note: "   " })); // an empty note adds nothing
    await addCustomerNoteAction("cust-missing", form({ note: "x" })); // nor a note on nobody
    expect((await customersStore.get("cust-note-1"))?.notes).toHaveLength(1);
    // Edited and deleted as a lead's are (#298), logged without the text.
    const at = String(notes[0].at);
    await editCustomerNoteAction("cust-note-1", form({ at, note: "Wants a 7 seater by April" }));
    expect((await customersStore.get("cust-note-1"))?.notes?.[0]).toMatchObject({ text: "Wants a 7 seater by April", edited: expect.any(Number) });
    expect((await lastLines(1))[0][0]).toBe("Edited a note on the customer");
    await deleteCustomerNoteAction("cust-note-1", form({ at }));
    expect((await customersStore.get("cust-note-1"))?.notes).toEqual([]);
    expect((await lastLines(1))[0][0]).toBe("Deleted a note on the customer");
    expect(await editCustomerNoteAction("cust-edit-1", form({ at, note: "x" }))).toEqual({ error: "That note can't be changed." }); // a record with no notes
  });
});

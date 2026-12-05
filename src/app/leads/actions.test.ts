import { describe, expect, it, vi } from "vitest";
import { CONTACT_ERROR } from "@/lib/leads/constants";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
let role: string | undefined; // the demo bar's role; none is the owner
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (n: string) => (n === "checkwork-demo-role" && role ? { value: role } : undefined) }), headers: async () => ({ get: () => null }) }));
const { addLeadAction, assignLeadAction, setSpamAction, setStatusAction } = await import("./actions");
const { customersStore, getSettings, leadsStore, statusBack } = await import("@/lib/admin/collections");
const { noticesStore } = await import("@/lib/admin/notifications");
const { adminCars } = await import("@/lib/admin/stock-admin");
const { forSale } = await import("@/lib/stock/types");
const { listActivity } = await import("@/lib/admin/activity");

const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
const logged = async (id: string) => (await listActivity({ area: "leads" }, 1, 50)).rows.find((r) => r.refId === id)?.summary;
const pick = async (test: (l: Awaited<ReturnType<typeof leadsStore.list>>[number]) => boolean) => (await leadsStore.list()).find(test)!;

describe("who can have a lead (#302)", () => {
  it("gives it to anyone on the team but Finance, who come for the figures", async () => {
    const lead = await pick((l) => l.type !== "warranty" && l.status === "new");
    const { team } = await getSettings();
    const finance = team.find((t) => t.role === "Finance")!.name;
    const sales = team.find((t) => t.role === "Sales")!.name;
    expect(await assignLeadAction(lead.id, form({ assignedTo: finance }))).toEqual({ error: `${finance} is in Finance, who are not given leads.` });
    expect((await leadsStore.get(lead.id))!.assignedTo).toBe(lead.assignedTo);
    await assignLeadAction(lead.id, form({ assignedTo: sales }));
    expect((await leadsStore.get(lead.id))!.assignedTo).toBe(sales);
  });
});

describe("closing a lead (#55)", () => {
  it("needs a reason from the list, keeps the status it had, clears the follow-up, logs it, and Undo puts it back", async () => {
    const lead = await pick((l) => l.status === "contacted" && Boolean(l.followUpOn) && l.type !== "warranty");
    await setStatusAction(lead.id, form({ status: "closed" }));
    await setStatusAction(lead.id, form({ status: "closed", reason: "Price" })); // a lost reason is not a close reason
    expect((await leadsStore.get(lead.id))!.status).toBe("contacted");
    await setStatusAction(lead.id, form({ status: "closed", reason: "Duplicate", from: lead.status }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "closed", closedReason: "Duplicate", statusBefore: "contacted", followUpOn: undefined });
    expect(await logged(lead.id)).toBe("Moved the lead from Contacted to Closed: Duplicate");
    // Undo: the status it had and its follow-up day; the reason and the status before go with the closed status.
    await setStatusAction(lead.id, form({ status: "contacted", from: "closed", on: lead.followUpOn! }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "contacted", closedReason: undefined, statusBefore: undefined, followUpOn: lead.followUpOn });
  });
  it("is Reopened to the status it had, and never closes a lead already won", async () => {
    const lead = await pick((l) => l.status === "appointment" && l.type !== "warranty");
    await setStatusAction(lead.id, form({ status: "closed", reason: "Not interested" }));
    const closed = (await leadsStore.get(lead.id))!;
    expect(statusBack(closed)).toBe("appointment");
    await setStatusAction(lead.id, form({ status: statusBack(closed), from: "closed" }));
    expect((await leadsStore.get(lead.id))!.status).toBe("appointment");
    expect(statusBack({})).toBe("new"); // a record from before statusBefore
    // Undo of a step on a closed lead sends where Reopen went, so Reopen still goes there.
    await setStatusAction(lead.id, form({ status: "closed", reason: "Duplicate" }));
    await setStatusAction(lead.id, form({ status: "contacted", from: "closed" }));
    await setStatusAction(lead.id, form({ status: "closed", reason: "Duplicate", from: "contacted", before: "appointment" }));
    expect((await leadsStore.get(lead.id))!.statusBefore).toBe("appointment");
    const won = await pick((l) => l.status === "won");
    await setStatusAction(won.id, form({ status: "closed", reason: "Duplicate" }));
    expect((await leadsStore.get(won.id))!.status).toBe("won");
  });
  it("Close lead's Lost keeps why for Results and the status it had, and Reopen puts it back (#298)", async () => {
    const lead = await pick((l) => l.status === "appointment" && l.type !== "warranty" && !l.lostReason);
    await setStatusAction(lead.id, form({ status: "lost", reason: "Price", from: "appointment" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "lost", lostReason: "Price", statusBefore: "appointment", followUpOn: undefined });
    expect(await logged(lead.id)).toBe("Moved the lead from Appointment set to Lost: Price");
    const lost = (await leadsStore.get(lead.id))!;
    await setStatusAction(lead.id, form({ status: statusBack(lost), from: "lost" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "appointment", lostReason: undefined, statusBefore: undefined });
    await setStatusAction(lead.id, form({ status: "won", from: "appointment" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "won", statusBefore: "appointment" });
  });
  it("is never done to a warranty request, whose Lost already reads Closed", async () => {
    const lead = await pick((l) => l.type === "warranty" && l.status !== "lost");
    await setStatusAction(lead.id, form({ status: "closed", reason: "Duplicate" }));
    expect((await leadsStore.get(lead.id))!.status).toBe(lead.status);
  });
});

describe("spam (#56)", () => {
  it("marks an open lead spam, logs it, and Not spam puts back the status it had; never by the status buttons", async () => {
    const lead = await pick((l) => l.status === "contacted" && l.type !== "warranty");
    await setStatusAction(lead.id, form({ status: "spam" }));
    expect((await leadsStore.get(lead.id))!.status).toBe("contacted");
    await setSpamAction(lead.id, form({ spam: "yes", from: "contacted" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "spam", statusBefore: "contacted" });
    expect(await logged(lead.id)).toBe("Marked the lead as spam");
    expect(await setSpamAction(lead.id, form({ spam: "no", from: "contacted" }))).toEqual({ error: expect.any(String) }); // an old page
    await setSpamAction(lead.id, form({ spam: "no", from: "spam" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "contacted", statusBefore: undefined });
    expect(await logged(lead.id)).toBe("Marked the lead not spam");
  });
  it("clears Possible spam with Not spam, and Undo of either press puts Possible spam back", async () => {
    const lead = await pick((l) => l.status === "new");
    await leadsStore.update(lead.id, (l) => ({ ...l, maybeSpam: true }));
    await setSpamAction(lead.id, form({ spam: "no", from: "new" }));
    expect((await leadsStore.get(lead.id))!.maybeSpam).toBeUndefined();
    await setSpamAction(lead.id, form({ spam: "maybe", from: "new" })); // Undo
    expect((await leadsStore.get(lead.id))!.maybeSpam).toBe(true);
    await setSpamAction(lead.id, form({ spam: "yes", from: "new" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "spam", maybeSpam: undefined });
    await setSpamAction(lead.id, form({ spam: "maybe", from: "spam" })); // Undo
    expect(await leadsStore.get(lead.id)).toMatchObject({ status: "new", maybeSpam: true });
  });
  it("refuses anything but yes, no or maybe, and a lead won or lost", async () => {
    const won = await pick((l) => l.status === "won");
    await setSpamAction(won.id, form({ spam: "yes" }));
    await setSpamAction(won.id, form({ spam: "hacked" }));
    expect((await leadsStore.get(won.id))!.status).toBe("won");
  });
});

describe("Add a lead (#294)", () => {
  const base = { name: "Walk In Person", type: "enquiry", source: "Walk-in" };
  it("needs a name and a phone or an email, and checks each against the lists it offers", async () => {
    expect((await addLeadAction(undefined, form({ type: "enquiry", source: "Phone" })))?.errors).toMatchObject({ name: "Enter a name", phone: CONTACT_ERROR });
    expect((await addLeadAction(undefined, form({ ...base, phone: "087 12" })))?.errors?.phone).toBe("Enter a phone number we can call, like 087 123 4567.");
    expect((await addLeadAction(undefined, form({ ...base, email: "not an email" })))?.errors?.email).toBe("Enter a valid email");
    expect((await addLeadAction(undefined, form({ ...base, email: "a@example.ie", type: "warranty" })))?.errors?.type).toBe("Choose what they want"); // Aftersales' own
    expect((await addLeadAction(undefined, form({ ...base, email: "a@example.ie", source: "Website" })))?.errors?.source).toBe("Choose how they got in touch");
    expect((await addLeadAction(undefined, form({ ...base, email: "a@example.ie", carSlug: "no-such-car" })))?.errors).toEqual({ carSlug: "That car is not in stock" });
  });
  it("adds the lead with its car, makes their customer once and matches it after, logs it, and tells the salesperson", async () => {
    const { team } = await getSettings();
    const car = (await adminCars()).filter(forSale)[0];
    const phone = "087 555 0101";
    const r = await addLeadAction(undefined, form({ ...base, phone, type: "trade-in", message: "Wants a price for his Golf", carSlug: car.slug, assignedTo: team[1].name }));
    const lead = (await leadsStore.get(r!.id!))!;
    expect(lead).toMatchObject({ status: "new", source: "Walk-in", type: "trade-in", phone, email: "", message: "Wants a price for his Golf", carSlug: car.slug, assignedTo: team[1].name });
    expect(await logged(lead.id)).toBe("Added a lead");
    expect((await customersStore.list()).filter((c) => c.phone === phone)).toMatchObject([{ name: "Walk In Person", source: "Walk-in" }]);
    expect((await noticesStore.list()).find((n) => n.href === `/leads/${lead.id}`)).toMatchObject({ kind: "assigned", for: team[1].name });
    // The same number again, by phone and with nobody on it: the same customer, a second lead, and the whole team told of it.
    const again = await addLeadAction(undefined, form({ ...base, phone, source: "Phone", assignedTo: "Somebody Else" }));
    expect((await leadsStore.get(again!.id!))?.assignedTo).toBeUndefined(); // only someone on the team
    expect((await customersStore.list()).filter((c) => c.phone === phone)).toHaveLength(1);
    expect((await noticesStore.list()).find((n) => n.href === `/leads/${again!.id}`)).toMatchObject({ kind: "lead", text: "Car enquiry" });
  });
});

describe("editing and deleting a note (#298)", () => {
  it("lets anyone on the team change a note a person wrote (#305); a note the site wrote only an owner or manager", async () => {
    const { mayChangeNote } = await import("@/lib/admin/note-max");
    expect(mayChangeNote({ by: "Conor Doyle" }, "Conor Doyle", false)).toBe(true);
    expect(mayChangeNote({ by: "Conor Doyle" }, "Niamh Kavanagh", false)).toBe(true);
    expect(mayChangeNote({ by: "Conor Doyle" }, "", false)).toBe(false); // nobody signed in
    expect(mayChangeNote({}, "Conor Doyle", false)).toBe(false); // the site's own (WhatsApp) note
    expect(mayChangeNote({}, "", false)).toBe(false);
    expect(mayChangeNote({ by: "Conor Doyle" }, "Aoife Brennan", true)).toBe(true);
  });
  it("edits the text, marks it edited and logs it without the words; an empty edit is refused; Delete removes it", async () => {
    const { editNoteAction, deleteNoteAction } = await import("./actions");
    const lead = await pick((l) => l.notes.length === 0 && l.type !== "warranty");
    await leadsStore.put({ ...lead, notes: [{ at: 1000, text: "Rang, no answer", by: "Conor Doyle" }, { at: 2000, text: "Keep me" }] });
    expect(await editNoteAction(lead.id, form({ at: "1000", note: "   " }))).toEqual({ error: "That note can't be changed." });
    await editNoteAction(lead.id, form({ at: "1000", note: "Rang twice, no answer" }));
    expect((await leadsStore.get(lead.id))!.notes[0]).toMatchObject({ at: 1000, text: "Rang twice, no answer", by: "Conor Doyle", edited: expect.any(Number) });
    expect(await logged(lead.id)).toBe("Edited a note");
    await deleteNoteAction(lead.id, form({ at: "1000" }));
    expect((await leadsStore.get(lead.id))!.notes).toEqual([{ at: 2000, text: "Keep me" }]);
    expect(await logged(lead.id)).toBe("Deleted a note");
    expect(await deleteNoteAction(lead.id, form({ at: "1000" }))).toEqual({ error: "That note can't be deleted." }); // gone already
    const { activityFor } = await import("@/lib/admin/activity");
    expect((await activityFor("lead", lead.id)).slice(0, 2).map((e) => e.summary)).toEqual(["Deleted a note", "Edited a note"]); // the lead's History
  });
});

describe("sales work any lead, not only their own (#305)", () => {
  it("a salesperson changes the notes, status, person and follow-up on a lead given to someone else, and Activity names them", async () => {
    const { editNoteAction, deleteNoteAction, setFollowUpAction } = await import("./actions");
    const { team } = await getSettings();
    const sales = team.filter((t) => t.role === "Sales");
    const other = team.find((t) => t.role === "Manager")!.name;
    const lead = await pick((l) => l.status === "new" && l.type !== "warranty" && l.notes.length === 0);
    await leadsStore.put({ ...lead, assignedTo: other, notes: [{ at: 1000, text: "Rang, no answer", by: other }, { at: 2000, text: "From WhatsApp", auto: true }] });
    role = "Sales";
    try {
      expect(await editNoteAction(lead.id, form({ at: "1000", note: "Rang twice" }))).toBeUndefined();
      expect((await leadsStore.get(lead.id))!.notes[0]).toMatchObject({ text: "Rang twice", by: other });
      const last = async () => (await listActivity({ area: "leads" }, 1, 50)).rows.find((r) => r.refId === lead.id);
      expect(await last()).toMatchObject({ summary: "Edited a note", actor: sales[0].name });
      // The site's own note stays with owners and managers.
      expect(await deleteNoteAction(lead.id, form({ at: "2000" }))).toEqual({ error: "That note can't be deleted." });
      expect(await deleteNoteAction(lead.id, form({ at: "1000" }))).toBeUndefined();
      expect((await leadsStore.get(lead.id))!.notes.map((n) => n.at)).toEqual([2000]);
      await setStatusAction(lead.id, form({ status: "contacted", from: "new" }));
      await setFollowUpAction(lead.id, form({ in: "1" }));
      await assignLeadAction(lead.id, form({ assignedTo: sales[0].name }));
      expect(await leadsStore.get(lead.id)).toMatchObject({ status: "contacted", assignedTo: sales[0].name, followUpOn: expect.any(String) });
      expect(await last()).toMatchObject({ actor: sales[0].name });
    } finally {
      role = undefined;
    }
  });
});

describe("a follow-up with a time (#298)", () => {
  it("keeps an optional time with a quick choice or a day typed in, refuses a bad one, and Clear takes both", async () => {
    const { setFollowUpAction } = await import("./actions");
    const { addDays, dublinDay } = await import("@/lib/admin/format");
    const lead = await pick((l) => l.status === "contacted" && l.type !== "warranty");
    await setFollowUpAction(lead.id, form({ in: "3", at: "10:30" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ followUpOn: addDays(dublinDay(), 3), followUpAt: "10:30" });
    expect(await logged(lead.id)).toMatch(/^Set a follow-up for .+ at 10:30$/);
    const day = addDays(dublinDay(), 5);
    await setFollowUpAction(lead.id, form({ on: day, at: "25:00" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ followUpOn: day, followUpAt: undefined });
    await setFollowUpAction(lead.id, form({ on: day, at: "09:00" })); // the same day, a time added
    expect((await leadsStore.get(lead.id))!.followUpAt).toBe("09:00");
    await setFollowUpAction(lead.id, form({ clear: "1", at: "09:00" }));
    expect(await leadsStore.get(lead.id)).toMatchObject({ followUpOn: undefined, followUpAt: undefined });
  });
});

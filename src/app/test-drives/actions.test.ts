import { describe, expect, it, vi } from "vitest";
import { DEMO_PROFILE } from "@/lib/tenancy/profile";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
const { addDriveAction, assignDriveAction, driveStepAction, findCustomersAction, moveDriveAction, setDriveStatusAction } = await import("./actions");
const { customersStore, drivesStore, getSettings, leadsStore, leadStatusSteps } = await import("@/lib/admin/collections");
const { noticesStore } = await import("@/lib/admin/notifications");
const { listActivity } = await import("@/lib/admin/activity");
const { adminCars } = await import("@/lib/admin/stock-admin");
const { addDays, dublinDay } = await import("@/lib/admin/format");
const { driveTimes } = await import("@/lib/leads/constants");
const { isBankHoliday } = await import("@/lib/bank-holidays");
const { forSale } = await import("@/lib/stock/types");

const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
const today = dublinDay();
// Days from today on that match: an open day, a closed one, a bank holiday.
const firstDay = (from: number, test: (d: string) => boolean) => Array.from({ length: 60 }, (_, i) => addDays(today, from + i)).find(test);
const open = (from: number) => firstDay(from, (d) => driveTimes(d, DEMO_PROFILE.hours).length > 0)!;
const base = async (o: Record<string, string> = {}) => ({ name: "Desk booker", phone: "+353 83 000 1234", carSlug: (await adminCars()).filter(forSale)[5].slug, date: open(20), time: "11:00", ...o });

describe("a booking taken at the desk", () => {
  it("says what is missing", async () => {
    const r = await addDriveAction(undefined, form({}));
    expect(Object.keys(r?.errors ?? {})).toEqual(expect.arrayContaining(["name", "phone", "carSlug", "date", "time"]));
  });
  it("tells a missing phone from one that is not a number", async () => {
    expect((await addDriveAction(undefined, form(await base({ phone: "" }))))?.errors?.phone).toBe("Enter a phone number");
    expect((await addDriveAction(undefined, form(await base({ phone: "087 12" }))))?.errors?.phone).toBe("Enter a phone number we can call, like 087 123 4567.");
  });
  it("refuses a car not in stock, a day gone, a day too far, a closed day and a time out of hours", async () => {
    expect((await addDriveAction(undefined, form(await base({ carSlug: "no-such-car" }))))?.errors).toEqual({ carSlug: "That car is not in stock" });
    const sold = (await adminCars()).find((c) => c.soldAt)!;
    expect((await addDriveAction(undefined, form(await base({ carSlug: sold.slug }))))?.errors).toEqual({ carSlug: "That car is no longer for sale" });
    expect((await addDriveAction(undefined, form(await base({ date: "2020-01-01" }))))?.errors?.date).toBe("Choose a day that has not passed");
    expect((await addDriveAction(undefined, form(await base({ date: addDays(today, 75) }))))?.errors?.date).toBe("Choose a day in the next two months");
    const closed = firstDay(1, (d) => driveTimes(d, DEMO_PROFILE.hours).length === 0 && !isBankHoliday(d));
    if (closed) expect((await addDriveAction(undefined, form(await base({ date: closed }))))?.errors?.date).toBe("We're closed that day");
    const holiday = firstDay(1, isBankHoliday);
    if (holiday) expect((await addDriveAction(undefined, form(await base({ date: holiday }))))?.errors?.date).toBe("That's a bank holiday. We're closed");
    expect((await addDriveAction(undefined, form(await base({ time: "06:00" }))))?.errors?.time).toMatch(/^Choose a time from /);
    // Saturday closes at 16:00, so the last drive starts at 15:00: 17:30 is refused on the server, whatever the form sent.
    const sat = firstDay(1, (d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 6 && driveTimes(d, DEMO_PROFILE.hours).length > 0)!;
    expect((await addDriveAction(undefined, form(await base({ date: sat, time: "17:30" }))))?.errors?.time).toBe("Choose a time from 10:00 to 15:00");
  });
  it("refuses moving a booking to a closed day or out of hours", async () => {
    const drive = (await drivesStore.list()).find((d) => d.status === "requested" || d.status === "confirmed")!;
    const closed = firstDay(1, (d) => driveTimes(d, DEMO_PROFILE.hours).length === 0 && !isBankHoliday(d))!;
    expect((await moveDriveAction(drive.id, undefined, form({ date: closed, time: "11:00" })))?.errors?.date).toBe("We're closed that day");
    expect((await moveDriveAction(drive.id, undefined, form({ date: open(20), time: "18:30" })))?.errors?.time).toMatch(/^Choose a time from /);
    expect((await drivesStore.get(drive.id))!.startsAt).toBe(drive.startsAt);
  });
  it("books a free time, refuses the same car within the slot, and keeps who takes them out only if they are on the team", async () => {
    const team = (await getSettings()).team;
    const first = await addDriveAction(undefined, form(await base({ date: open(25), assignedTo: team[1].name })));
    expect(first?.done).toContain("Booked Desk booker");
    const made = (await drivesStore.list()).find((d) => d.name === "Desk booker" && dublinDay(d.startsAt) === open(25))!;
    expect(first?.id).toBe(made.id); // the form opens the booking made
    expect(made).toMatchObject({ status: "confirmed", assignedTo: team[1].name });
    expect((await addDriveAction(undefined, form(await base({ date: open(25), time: "11:30" }))))?.errors?.time).toMatch(/already booked around then/);
    await addDriveAction(undefined, form(await base({ date: open(30), name: "Outsider pick", assignedTo: "Somebody Else" })));
    expect((await drivesStore.list()).find((d) => d.name === "Outsider pick")!.assignedTo).toBeUndefined();
  });
});

describe("a booking for someone new (#294)", () => {
  it("makes their lead, at the appointment, and their customer; booking them again makes no second lead", async () => {
    const { customersStore } = await import("@/lib/admin/collections");
    const phone = "+353 83 555 0199";
    await addDriveAction(undefined, form(await base({ name: "New Driver", phone, date: open(35) })));
    const theirs = async () => (await leadsStore.list()).filter((l) => l.name === "New Driver");
    expect(await theirs()).toMatchObject([{ name: "New Driver", type: "test-drive", status: "appointment", source: "Other" }]);
    expect((await customersStore.list()).filter((c) => c.phone === phone)).toHaveLength(1);
    const second = await addDriveAction(undefined, form(await base({ name: "New Driver", phone: "083 555 0199", date: open(40) }))); // the same number, written another way
    expect(await theirs()).toHaveLength(1);
    // Both bookings keep the lead's id; the first, which made the customer, keeps theirs too (#299).
    const [lead] = await theirs();
    const customer = (await customersStore.list()).find((c) => c.phone === phone)!;
    const drives = (await drivesStore.list()).filter((d) => d.name === "New Driver");
    expect(drives.map((d) => d.leadId)).toEqual([lead.id, lead.id]);
    expect(drives.find((d) => d.id !== second?.id)?.customerId).toBe(customer.id);
  });
});

describe("a booking made from a lead", () => {
  it("moves a new lead on to Appointment set, with a note, so it leaves the to-answer lists", async () => {
    const lead = (await leadsStore.list()).find((l) => l.status === "new" && leadStatusSteps(l.type).includes("appointment"))!;
    const r = await addDriveAction(undefined, form(await base({ name: lead.name, date: open(25), time: "12:00", leadId: lead.id })));
    expect(r?.done).toBeTruthy();
    const after = (await leadsStore.get(lead.id))!;
    expect(after.status).toBe("appointment");
    expect(after.notes.at(-1)?.text).toMatch(/^Booked a test drive in /);
    const logged = (await listActivity({ area: "leads" }, 1, 50)).rows.find((r) => r.refId === lead.id);
    expect(logged?.summary).toMatch(/^Moved the lead from .+ to /);
  });
});

describe("a booking's status and who takes it out", () => {
  it("moves only to a known status", async () => {
    const drive = (await drivesStore.list()).find((d) => d.status === "requested" && d.startsAt > Date.now())!;
    await setDriveStatusAction(drive.id, "hacked");
    expect((await drivesStore.get(drive.id))!.status).toBe("requested");
    await setDriveStatusAction(drive.id, "confirmed", "requested");
    expect((await drivesStore.get(drive.id))!.status).toBe("confirmed");
  });
  it("refuses a press from a page loaded before someone else moved the drive", async () => {
    const drive = (await drivesStore.list()).find((d) => d.status === "requested")!;
    await setDriveStatusAction(drive.id, "cancelled", "requested");
    expect(await setDriveStatusAction(drive.id, "confirmed", "requested")).toMatchObject({ error: expect.any(String) });
    expect((await drivesStore.get(drive.id))!.status).toBe("cancelled");
  });
  it("refuses a second press from an old page, so its Undo can never revert a colleague's", async () => {
    const drive = (await drivesStore.list()).find((d) => d.status === "requested" && d.startsAt > Date.now())!;
    await setDriveStatusAction(drive.id, "confirmed", "requested");
    expect(await setDriveStatusAction(drive.id, "confirmed", "requested")).toMatchObject({ error: expect.any(String) });
  });
  it("refuses to confirm a request whose time has passed; cancelling it still works", async () => {
    const past = (await drivesStore.list()).find((d) => d.status === "requested" && d.startsAt <= Date.now()) ?? (await drivesStore.list()).find((d) => d.status === "requested")!;
    await drivesStore.update(past.id, (d) => ({ ...d, startsAt: Date.now() - 60_000 }));
    expect(await setDriveStatusAction(past.id, "confirmed", "requested")).toEqual({ error: "This time has passed. Book a new time or cancel it." });
    expect((await drivesStore.get(past.id))!.status).toBe("requested");
    await setDriveStatusAction(past.id, "cancelled", "requested");
    expect((await drivesStore.get(past.id))!.status).toBe("cancelled");
  });
  it("is someone on the team, or nobody; any other name is refused", async () => {
    const drive = (await drivesStore.list())[0];
    const name = (await getSettings()).team[1].name;
    await assignDriveAction(drive.id, form({ assignedTo: name }));
    expect((await drivesStore.get(drive.id))!.assignedTo).toBe(name);
    await assignDriveAction(drive.id, form({ assignedTo: "Somebody Else" }));
    expect((await drivesStore.get(drive.id))!.assignedTo).toBe(name);
    await assignDriveAction(drive.id, form({ assignedTo: "" }));
    expect((await drivesStore.get(drive.id))!.assignedTo).toBeUndefined();
  });
});

describe("giving a test drive to someone", () => {
  it("tells them in their bell", async () => {
    const drive = (await drivesStore.list())[1];
    const name = (await getSettings()).team[3].name; // a manager: Finance are not given test drives (#302)
    await assignDriveAction(drive.id, form({ assignedTo: "" }));
    const count = async () => (await noticesStore.list()).filter((n) => n.for === name && n.href === `/test-drives/${drive.id}`).length;
    const before = await count();
    await assignDriveAction(drive.id, form({ assignedTo: name }));
    expect(await count()).toBe(before + 1);
  });
});

describe("a step asked about in a dialog", () => {
  it("Mark done keeps how it went and the note, logs the outcome but never the note, and sets a follow-up on their open lead", async () => {
    const lead = (await leadsStore.list()).find((l) => (l.status === "new" || l.status === "contacted") && l.type !== "warranty" && l.email && !l.followUpOn)!;
    const id = "drive-outcome-test";
    await drivesStore.put({ id, name: lead.name, email: lead.email, phone: "", carSlug: "car-1", carTitle: "Car", startsAt: Date.now() - 3_600_000, status: "confirmed", notes: "", createdAt: 0 });
    await driveStepAction(id, form({ status: "completed", from: "confirmed", outcome: "wants-finance", note: "Asked about 48 months", in: "3" }));
    expect(await drivesStore.get(id)).toMatchObject({ status: "completed", outcome: "wants-finance", outcomeNote: "Asked about 48 months" });
    expect((await leadsStore.get(lead.id))!.followUpOn).toBe(addDays(today, 3));
    const logged = (await listActivity({ area: "test-drives" }, 1, 50)).rows.find((r) => r.refId === id);
    expect(logged?.summary).toBe("Changed the test drive from Confirmed to Completed: Wants finance");
    // Undo: back to Confirmed, and how it went goes with it.
    await driveStepAction(id, form({ status: "confirmed", from: "completed" }));
    const back = (await drivesStore.get(id))!;
    expect([back.status, back.outcome, back.outcomeNote]).toEqual(["confirmed", undefined, undefined]);
  });
  it("Mark done with nothing picked is saved as just Completed, with no outcome, and Undo still takes it back", async () => {
    const id = "drive-outcome-none";
    await drivesStore.put({ id, name: "X", email: "", phone: "", carSlug: "car-1", carTitle: "Car", startsAt: Date.now() - 3_600_000, status: "confirmed", notes: "", createdAt: 0 });
    expect(await driveStepAction(id, form({ status: "completed", from: "confirmed", outcome: "", note: "" }))).toBeUndefined();
    const done = (await drivesStore.get(id))!;
    expect([done.status, done.outcome, done.outcomeNote]).toEqual(["completed", undefined, undefined]);
    const logged = (await listActivity({ area: "test-drives" }, 1, 50)).rows.find((r) => r.refId === id);
    expect(logged?.summary).toBe("Changed the test drive from Confirmed to Completed");
    await driveStepAction(id, form({ status: "confirmed", from: "completed" }));
    expect((await drivesStore.get(id))!.status).toBe("confirmed");
  });
  it("keeps a note given without an outcome", async () => {
    const id = "drive-outcome-note";
    await drivesStore.put({ id, name: "X", email: "", phone: "", carSlug: "car-1", carTitle: "Car", startsAt: Date.now() - 3_600_000, status: "confirmed", notes: "", createdAt: 0 });
    await driveStepAction(id, form({ status: "completed", from: "confirmed", note: "Will call back" }));
    expect(await drivesStore.get(id)).toMatchObject({ status: "completed", outcomeNote: "Will call back" });
    expect((await drivesStore.get(id))!.outcome).toBeUndefined();
  });
  it("refuses an outcome it does not know", async () => {
    const id = "drive-outcome-bad";
    await drivesStore.put({ id, name: "X", email: "", phone: "", carSlug: "car-1", carTitle: "Car", startsAt: Date.now() - 3_600_000, status: "confirmed", notes: "", createdAt: 0 });
    expect(await driveStepAction(id, form({ status: "completed", from: "confirmed", outcome: "loved-it" }))).toEqual({ error: "Choose how it went" });
  });
  it("Confirm gives it to who takes them out, and its Undo takes it back off them", async () => {
    const drive = (await drivesStore.list()).find((d) => d.status === "requested" && !d.assignedTo)!;
    const name = (await getSettings()).team[1].name;
    await driveStepAction(drive.id, form({ status: "confirmed", from: "requested", assignedTo: name }));
    expect(await drivesStore.get(drive.id)).toMatchObject({ status: "confirmed", assignedTo: name });
    await driveStepAction(drive.id, form({ status: "requested", from: "confirmed", assignedTo: "" }));
    const back = (await drivesStore.get(drive.id))!;
    expect([back.status, back.assignedTo]).toEqual(["requested", undefined]);
  });
});

describe("finding a customer to book", () => {
  it("finds them by name, and sends only what fills the form", async () => {
    const c = (await customersStore.list())[0];
    const found = await findCustomersAction(c.name.split(" ")[0]);
    expect(found).toContainEqual({ id: c.id, name: c.name, phone: c.phone, email: c.email });
    expect(Object.keys(found[0]).sort()).toEqual(["email", "id", "name", "phone"]);
    expect(await findCustomersAction("a")).toEqual([]);
  });
});

import type { TestDrive } from "./collections";
import { HOUR } from "@/lib/time";
import { TEST_DRIVE, driveTimes, phoneError } from "@/lib/leads/constants";
import { DEMO_PROFILE, type Hours } from "@/lib/tenancy/profile";
import { addDays, addMonths, dublinDateTime, dublinDay, dublinMs } from "./format";
import { slugId } from "./stock-admin-pure";
import { matchesAny, parsePersonQuery, type PersonQuery } from "./person-match";

// A seeded booking whose time has passed: a confirmed one went ahead, a request moves to the same time the next day. So the demo, opened
// at any hour, never shows a drive that already happened still waiting to be confirmed.
export function settleSeededDrive(startsAt: number, status: DriveStatus, now: number): { startsAt: number; status: DriveStatus } {
  if (startsAt > now || !isOpenDrive({ status })) return { startsAt, status };
  if (status === "confirmed") return { startsAt, status: "completed" };
  return { startsAt: seededSlot(addDays(dublinDay(startsAt), 1), dublinDateTime(startsAt).slice(11)), status };
}

// A seeded booking inside opening hours: a closed day (a Sunday, a bank holiday) moves to the next open one (`step` -1: the one before, so
// a past booking stays past), and a time outside the day's slots moves to the nearest one (17:30 on a Saturday becomes 15:00).
export function seededSlot(day: string, time: string, step: 1 | -1 = 1): number {
  // A fortnight at most: a site with no opening hours set keeps the time asked for rather than looping for ever.
  // The demo's seed only: the demo business's hours.
  for (let i = 0; i < 14 && !driveTimes(day, DEMO_PROFILE.hours).length; i++) day = addDays(day, step);
  const t = driveTimes(day, DEMO_PROFILE.hours);
  return dublinMs(day, t.length ? (t.find((x) => x >= time) ?? t.at(-1)!) : time);
}

// Agenda helpers for the test drive bookings. Pure, so the grouping and the checks are tested. How far ahead, and on which days and
// times, is TEST_DRIVE and driveTimes (src/lib/leads/constants.ts), shared with the website's booking form.

export const DRIVE_STATUSES = ["requested", "confirmed", "completed", "no-show", "cancelled"] as const;
export type DriveStatus = (typeof DRIVE_STATUSES)[number];
export const DRIVE_STATUS_LABELS: Record<DriveStatus, string> = { requested: "Requested", confirmed: "Confirmed", completed: "Completed", "no-show": "No show", cancelled: "Cancelled" };

// The desk booking's limits: the form shows them and the server checks the same numbers.
export const DRIVE_LIMITS = { name: 80, phone: 30, notes: 300 } as const;
// A booking's phone, for the server and the form's check as it is fixed: missing, or typed but not a number we can call.
export const drivePhoneError = (v: string) => (!v.trim() ? "Enter a phone number" : phoneError(v.trim()) ? "Enter a valid phone number" : undefined);

// Two bookings for the same car within the slot (an hour by default) of each other clash: one car cannot be out twice. The same car by its
// id, so a booking made before an edit to the car's make, model or year still counts.
export function clashes(drives: TestDrive[], carSlug: string, startsAt: number, ignoreId?: string, windowMs = HOUR): TestDrive[] {
  return drives.filter((d) => d.id !== ignoreId && slugId(d.carSlug) === slugId(carSlug) && isOpenDrive(d) && Math.abs(d.startsAt - startsAt) < windowMs);
}

export const isOpenDrive = (d: Pick<TestDrive, "status">) => d.status === "requested" || d.status === "confirmed";

// What the dashboard's slot picker needs: the open days from today (the desk can book today, the website from tomorrow) to TEST_DRIVE's
// limit, each car's open bookings in Irish time by car id (but `ignoreId`, the booking being moved), and now. `hours`: the dealer's. Pure, so it is tested.
export function slotData(drives: TestDrive[], hours: Hours, ignoreId?: string, now = Date.now()) {
  const today = dublinDay(now);
  const last = addMonths(today, TEST_DRIVE.monthsAhead);
  const days: string[] = [];
  for (let d = today; d <= last; d = addDays(d, 1)) if (driveTimes(d, hours).length > 0) days.push(d);
  const taken: Record<string, string[]> = {};
  for (const d of drives) if (d.id !== ignoreId && isOpenDrive(d) && d.startsAt > now - HOUR) (taken[slugId(d.carSlug)] ??= []).push(dublinDateTime(d.startsAt));
  return { days, taken, now: dublinDateTime(now) };
}

// What the dealer can do next from each status. Anything else is not offered (and a booking that is over has nothing).
export const DRIVE_NEXT: Partial<Record<DriveStatus, [DriveStatus, string][]>> = {
  requested: [["confirmed", "Confirm"], ["cancelled", "Cancel test drive"]],
  confirmed: [["completed", "Mark done"], ["no-show", "No show"], ["cancelled", "Cancel test drive"]],
};

// The requests still to confirm that have not happened yet, soonest first: Today's "Waiting to be confirmed".
export const waitingDrives = (drives: TestDrive[], now = Date.now()) => drives.filter((d) => d.status === "requested" && d.startsAt > now).sort((a, b) => a.startsAt - b.startsAt);

// The List view: a search on name, phone, email or car, then the status, who has it ("none" for nobody), whether it is still to come, and
// (car=gone) an open booking on a car no longer for sale, from `gone`, the ids of those cars.
export type DriveFilter = { q?: string; status?: string; with?: string; when?: string; car?: string };
export function filterDrives(drives: TestDrive[], f: DriveFilter, now = Date.now(), gone: Set<string> = new Set()): TestDrive[] {
  const q = (f.q ?? "").trim().toLowerCase().slice(0, 60);
  return drives.filter(
    (d) =>
      (!q || [d.name, d.phone, d.email, d.carTitle].some((x) => x.toLowerCase().includes(q))) &&
      (!f.status || d.status === f.status) &&
      (!f.with || (f.with === "none" ? !d.assignedTo : d.assignedTo === f.with)) &&
      (!f.when || (f.when === "past" ? d.startsAt < now : d.startsAt >= now)) &&
      (f.car !== "gone" || (isOpenDrive(d) && gone.has(slugId(d.carSlug)))),
  );
}

// How a drive went, asked on Mark done and kept on the booking, so the results can count them later.
export const DRIVE_OUTCOMES = ["interested", "not-for-them", "wants-finance", "wants-to-think"] as const;
export type DriveOutcome = (typeof DRIVE_OUTCOMES)[number];
export const DRIVE_OUTCOME_LABELS: Record<DriveOutcome, string> = { interested: "Interested", "not-for-them": "Not for them", "wants-finance": "Wants finance", "wants-to-think": "Wants to think" };
export const parseDriveOutcome = (v: unknown): DriveOutcome | undefined => (DRIVE_OUTCOMES as readonly unknown[]).includes(v) ? (v as DriveOutcome) : undefined;

// The List's order before a column is sorted: today and what is still to come, soonest first, then the past, latest first.
export function upcomingFirst<T extends Pick<TestDrive, "startsAt">>(drives: T[], now = Date.now()): T[] {
  const today = dublinDay(now);
  const ahead = (d: T) => dublinDay(d.startsAt) >= today;
  return [...drives.filter(ahead).sort((a, b) => a.startsAt - b.startsAt), ...drives.filter((d) => !ahead(d)).sort((a, b) => b.startsAt - a.startsAt)];
}

// The newest of `recs` (a lead, a customer) with the booking's email or phone: the drive is linked to them by who it is for.
export function samePerson<T extends { email?: string; phone?: string; createdAt: number }>(d: Pick<TestDrive, "email" | "phone">, recs: T[]): T | undefined {
  const qs = [d.email, d.phone].map((v) => (v ? parsePersonQuery(v) : null)).filter((q): q is PersonQuery => q !== null);
  return qs.length ? recs.filter((r) => matchesAny(r, qs)).sort((a, b) => b.createdAt - a.createdAt)[0] : undefined;
}

// The record a booking points to by its id (`leadId`, `customerId`), else, for one made without it, the newest with its email or phone.
export const linked = <T extends { id: string; email?: string; phone?: string; createdAt: number }>(id: string | undefined, d: Pick<TestDrive, "email" | "phone">, recs: T[]): T | undefined =>
  (id ? recs.find((r) => r.id === id) : undefined) ?? samePerson(d, recs);

export const parseDriveStatus = (v: unknown): DriveStatus | undefined => (DRIVE_STATUSES as readonly unknown[]).includes(v) ? (v as DriveStatus) : undefined;

import { describe, expect, it, vi } from "vitest";
import type { Lead, TeamMember } from "./collections";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
const sendTo = vi.fn<(to: string[], mail: { subject: string; text: string }) => Promise<{ sent: number; failed: number }>>(async (to) => ({ sent: to.length, failed: 0 }));
vi.mock("@/lib/leads/mail", () => ({ sendTo }));
const { digestGroups, sendFollowUpDigest } = await import("./follow-up-digest");
const { leadsStore, settingsStore, getSettings } = await import("./collections");
const { jobState } = await import("./job-state");

const team: TeamMember[] = [
  { id: "1", name: "Aoife", email: "aoife@x.example", role: "Owner" },
  { id: "2", name: "Conor", email: "conor@x.example", role: "Sales" },
  { id: "3", name: "Ciara", email: "ciara@x.example", role: "Manager" },
  { id: "4", name: "Niamh", email: "niamh@x.example", role: "Finance" },
];
const lead = (id: string, o: Partial<Lead>) => ({ id, status: "contacted", ...o }) as Lead;

describe("digestGroups", () => {
  it("sends each salesperson their own due follow-ups, and unassigned ones to owners and managers", () => {
    const g = digestGroups(
      [
        lead("mine", { assignedTo: "Conor", followUpOn: "2026-11-11" }),
        lead("late", { assignedTo: "Conor", followUpOn: "2026-11-01" }),
        lead("later", { assignedTo: "Conor", followUpOn: "2026-11-12" }),
        lead("nobody", { followUpOn: "2026-11-10" }),
        lead("gone", { assignedTo: "Someone who left", followUpOn: "2026-11-11" }),
        lead("won", { assignedTo: "Conor", followUpOn: "2026-11-01", status: "won" }),
      ],
      team,
      "2026-11-11",
    );
    expect(Object.fromEntries([...g].map(([k, v]) => [k, v.map((l) => l.id)]))).toEqual({ "conor@x.example": ["mine", "late"], "aoife@x.example": ["nobody", "gone"], "ciara@x.example": ["nobody", "gone"] });
  });
  it("leaves out whoever turned the morning email off (#142)", () => {
    const g = digestGroups([lead("mine", { assignedTo: "Conor", followUpOn: "2026-11-11" }), lead("nobody", { followUpOn: "2026-11-10" })], team, "2026-11-11", (e) => e !== "conor@x.example" && e !== "ciara@x.example");
    expect([...g.keys()]).toEqual(["aoife@x.example"]);
  });
});

describe("sendFollowUpDigest", () => {
  it("sends nothing when it is switched off, one email per person when on, and counts only what went", async () => {
    await settingsStore.reset();
    await settingsStore.put({ ...(await getSettings()), notifications: { followUps: false } });
    expect(await sendFollowUpDigest()).toEqual({ sent: 0 });
    await settingsStore.put({ ...(await getSettings()), notifications: { followUps: true } });
    const lead = (await leadsStore.list()).find((l) => l.status === "contacted")!;
    await leadsStore.put({ ...lead, followUpOn: "2020-01-01", assignedTo: undefined });
    sendTo.mockClear();
    await jobState.reset();
    const { sent } = await sendFollowUpDigest();
    expect(sent).toBe(sendTo.mock.calls.length);
    expect(sent).toBeGreaterThan(0);
    const [, mail] = sendTo.mock.calls[0];
    expect(mail.subject).toMatch(/follow-ups? today$/);
    expect(mail.text).toContain(`/leads/`);
    await jobState.reset();
    sendTo.mockRejectedValueOnce(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendFollowUpDigest()).toEqual({ sent: sent - 1, notSent: 1 });
  });
  it("goes once a day: a re-run the same day sends only to whoever it missed", async () => {
    await jobState.reset();
    sendTo.mockClear();
    sendTo.mockRejectedValueOnce(new Error("down"));
    const first = await sendFollowUpDigest();
    expect(first.notSent).toBe(1);
    const missed = sendTo.mock.calls[0][0];
    sendTo.mockClear();
    expect(await sendFollowUpDigest()).toEqual({ sent: 1 });
    expect(sendTo.mock.calls.map((c) => c[0])).toEqual([missed]);
    expect(await sendFollowUpDigest()).toEqual({ sent: 0 });
  });
  it("two runs at once (a queue message delivered twice, #312) email each person once", async () => {
    await jobState.reset();
    sendTo.mockClear();
    const runs = await Promise.all([sendFollowUpDigest(), sendFollowUpDigest()]);
    const to = sendTo.mock.calls.map((c) => c[0][0]);
    expect(to.length).toBeGreaterThan(1);
    expect(new Set(to).size).toBe(to.length);
    expect(runs[0].sent + runs[1].sent).toBe(to.length);
  });
  it("the store failing after an email went never emails that person again on the retry (#312)", async () => {
    await jobState.reset();
    sendTo.mockClear();
    const update = jobState.update.bind(jobState);
    // The store goes down once the first email has gone: nothing after that send can be written.
    const spy = vi.spyOn(jobState, "update").mockImplementation((...a) => (sendTo.mock.calls.length ? Promise.reject(new Error("D1 down")) : update(...a)));
    const first = await sendFollowUpDigest();
    spy.mockRestore();
    expect(first.sent).toBe(1);
    expect(first.notSent).toBeGreaterThan(0);
    const went = sendTo.mock.calls[0][0][0];
    sendTo.mockClear();
    expect(await sendFollowUpDigest()).toEqual({ sent: first.notSent });
    expect(sendTo.mock.calls.map((c) => c[0][0])).not.toContain(went);
  });
});

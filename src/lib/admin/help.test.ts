import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const saved: unknown[] = [];
vi.mock("./docs", () => ({ defineCollection: () => ({ put: async (r: unknown) => void saved.push(r), list: async () => saved }) }));
vi.mock("./notifications", () => ({ notify: vi.fn(async () => {}) }));
let demo = false;
vi.mock("@/lib/tenancy/current", () => ({ currentDealer: async () => ({ id: "test-motors", name: "Test Motors", demo }), dealerBucket: async () => undefined }));
const sendTo = vi.fn<(to: string[], m: { subject: string; text: string; replyTo?: string }) => Promise<void>>(async () => {});
vi.mock("@/lib/leads/mail", () => ({ sendTo: (...a: Parameters<typeof sendTo>) => sendTo(...a) }));
import { addRequest } from "./help";
import { SUPPORT_EMAIL } from "@/lib/site";

const ask = { type: "Something isn't working" as const, message: "The stock page is blank", steps: "Opened Stock", from: "/stock", name: "Aoife Brennan", role: "Owner" };
beforeEach(() => {
  saved.length = 0;
  sendTo.mockClear();
  demo = false;
});

describe("a help request", () => {
  it("is saved and emailed to support with the dealer, type, message and sender", async () => {
    const r = await addRequest(ask, "aoife@dealer.ie");
    expect(saved).toEqual([r]);
    const [to, mail] = sendTo.mock.calls[0];
    expect(to).toEqual([SUPPORT_EMAIL]);
    expect(mail.subject).toBe("Help: Something isn't working, Test Motors");
    for (const part of ["Test Motors (test-motors)", "Aoife Brennan, Owner <aoife@dealer.ie>", "The stock page is blank", "Opened Stock", "/stock"]) expect(mail.text).toContain(part);
    expect(mail.replyTo).toBe("aoife@dealer.ie");
  });

  it("at a demo dealer is only saved", async () => {
    demo = true;
    await addRequest(ask);
    expect(saved).toHaveLength(1);
    expect(sendTo).not.toHaveBeenCalled();
  });

  it("is kept when the email fails, and the log names only its id", async () => {
    sendTo.mockRejectedValueOnce(new Error("No lead email went out"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await addRequest(ask, "aoife@dealer.ie");
    expect(saved).toEqual([r]);
    expect(log).toHaveBeenCalledWith(JSON.stringify({ job: "help-email", id: r.id, outcome: "failed" }));
    log.mockRestore();
  });
});

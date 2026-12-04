import { beforeEach, describe, expect, it, vi } from "vitest";

// The email that goes with a new lead or a lead given to someone, end to end: who it reaches when the owner is also the lead inbox.
vi.mock("server-only", () => ({}));
const { sendTo } = vi.hoisted(() => ({ sendTo: vi.fn(async () => ({ sent: 1, failed: 0 })) }));
vi.mock("@/lib/leads/mail", () => ({ leadRecipients: async () => ["aoife@dealer.ie", "conor@dealer.ie"], madeUp: () => false, sendTo }));
vi.mock("@/lib/push", () => ({ pushToTeam: async () => {} }));
vi.mock("@/lib/tenancy/current", async (real) => ({ ...(await real<object>()), currentDealer: async () => ({ id: "d1", name: "Test Motors" }) }));
vi.mock("@/lib/people", async () => {
  const { roleDefaults } = await import("@/lib/notify-rules");
  return {
    people: async () => [
      { name: "Aoife Brennan", email: "aoife@dealer.ie", role: "Owner", prefs: roleDefaults("Owner", false) },
      { name: "Conor Doyle", email: "conor@dealer.ie", role: "Sales", prefs: roleDefaults("Sales", false) },
    ],
  };
});
const { notify, noticeOfLead } = await import("./notifications");
const { addHandLead } = await import("./real-leads");

const hand = { name: "Pat", email: "", phone: "087 123 4567", type: "enquiry" as const, message: "", source: "Phone" as const, status: "new" as const };

describe("the new lead email (#295) when the owner is also the lead inbox", () => {
  beforeEach(() => sendTo.mockClear());
  it("skips the lead inbox for a website lead, which already sent it the whole lead", async () => {
    await notify(noticeOfLead({ id: "real-1", type: "enquiry" }), Date.now(), "enquiry", true);
    expect(sendTo).not.toHaveBeenCalled();
  });
  it("reaches the owner for a lead added by hand, which sent no lead email", async () => {
    await addHandLead(hand, "Conor Doyle");
    expect(sendTo).toHaveBeenCalledWith(["aoife@dealer.ie"], expect.anything());
  });
  it("reaches the salesperson a lead is given to", async () => {
    await addHandLead({ ...hand, phone: "086 765 4321", assignedTo: "Conor Doyle" }, "Aoife Brennan");
    expect(sendTo).toHaveBeenCalledWith(["conor@dealer.ie"], expect.anything());
  });
});

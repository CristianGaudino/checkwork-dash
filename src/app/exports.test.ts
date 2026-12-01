import { beforeEach, describe, expect, it, vi } from "vitest";

// The three CSV exports: who may have them, and that each is the list as it is filtered on the page.
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
beforeEach(() => vi.stubEnv("APP_ENV", "demo"));
let role = "Owner";
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "checkwork-demo-role" ? { value: role } : undefined) }),
  headers: async () => ({ get: () => null }),
}));
const stock = await import("./stock/export/route");
const leads = await import("./leads/export/route");
const customers = await import("./customers/export/route");
const sales = await import("./reports/export/route");
const { adminCars } = await import("@/lib/admin/stock-admin");
const { customersStore, salesStore } = await import("@/lib/admin/collections");
const { carCosts } = await import("@/lib/admin/costs");

const get = async (route: { GET: (r: Request) => Promise<Response> }, path: string) => route.GET(new Request(`http://localhost${path}`));
const lines = async (r: Response) => (await r.text()).replace(/^﻿/, "").trim().split("\r\n");

describe("the CSV exports", () => {
  it("leads and customers are personal data: owners and managers only", async () => {
    for (const r of ["Sales", "Finance"]) {
      role = r;
      expect((await get(leads, "/leads/export")).status).toBe(404);
      expect((await get(customers, "/customers/export")).status).toBe(404);
    }
    role = "Manager";
    expect((await get(leads, "/leads/export")).status).toBe(200);
  });

  it("stock follows the view and every filter, and has the costs only for the margins roles", async () => {
    role = "Owner";
    const all = await adminCars();
    const box = all.find((c) => c.gearbox === "automatic" && !c.soldAt)!;
    const rows = await lines(await get(stock, `/stock/export?view=all&gearbox=automatic&make=${box.makeSlug}`));
    expect(rows[0]).toContain("Cost (€)");
    expect(rows.length - 1).toBe(all.filter((c) => c.gearbox === "automatic" && c.makeSlug === box.makeSlug).length);
    expect(rows.slice(1).every((r) => r.includes("Automatic"))).toBe(true);
    role = "Sales";
    expect((await lines(await get(stock, "/stock/export")))[0]).not.toContain("Cost");
  });

  it("a sold car's margin is worked on what it sold for, as on the Stock page (#234)", async () => {
    role = "Owner";
    const [cars, sold, costs] = await Promise.all([adminCars(), salesStore.list(), carCosts()]);
    const car = cars.find((c) => c.soldAt && costs.has(c.id) && sold.some((s) => s.id === c.id && s.priceEur !== c.priceEur))!;
    const sale = sold.find((s) => s.id === car.id)!;
    const row = (await lines(await get(stock, "/stock/export?view=all"))).find((r) => r.includes(car.reg!))!;
    expect(row.endsWith(`,${sale.priceEur - costs.get(car.id)!.total}`)).toBe(true);
  });

  it("sales are for the margins roles only, for the period asked, without the buyer (#173)", async () => {
    for (const r of ["Sales"]) {
      role = r;
      expect((await get(sales, "/reports/export")).status).toBe(404);
    }
    role = "Finance";
    const res = await get(sales, "/reports/export?from=2026-01&to=2026-03");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toMatch(/filename="sales-[a-z0-9-]+-2026-01-to-2026-03\.csv"/);
    role = "Owner";
    const one = await get(sales, "/reports/export?from=2026-11&to=2026-11");
    expect(one.headers.get("Content-Disposition")).toMatch(/-2026-11\.csv"$/);
    const rows = await lines(await get(sales, "/reports/export?period=12"));
    expect(rows[0]).toMatch(/^Sale date,Registration,Make,Model,Year,Sale price/);
    expect(rows[0]).not.toMatch(/buyer|customer|email|phone/i);
    expect((await get(sales, "/reports/export?from=2026-05&to=2026-01")).status).toBe(400);
  });

  it("leads follow the status filter", async () => {
    role = "Owner";
    const rows = await lines(await get(leads, "/leads/export?status=won"));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.slice(1).every((r) => r.includes(",Won,"))).toBe(true);
  });

  it("customers follow the tab, its search and its filters", async () => {
    role = "Owner";
    const people = await customersStore.list();
    const agreed = people.filter((c) => c.marketingConsent).length;
    expect((await lines(await get(customers, "/customers/export?consent=true"))).length - 1).toBe(agreed);
    const one = people[0];
    const found = await lines(await get(customers, `/customers/export?q=${encodeURIComponent(one.email)}`));
    expect(found.slice(1).every((r) => r.includes(one.email))).toBe(true);
    expect((await lines(await get(customers, "/customers/export?tab=alerts&state=paused"))).slice(1).every((r) => r.includes(",No,"))).toBe(true);
    expect((await lines(await get(customers, "/customers/export?tab=alerts")))[0]).toMatch(/^Email,Alert,/);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Car } from "@/lib/stock/types";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
// These act as the demo's roles (the demo bar's cookie), which count only for a demo dealer, as the tests' dealer is (src/lib/tenancy/current.ts).
beforeEach(() => vi.stubEnv("APP_ENV", "demo"));

// The demo's stock switch is a cookie (src/lib/stock-source.ts); this run says DoneDeal.
let stockCookie = "donedeal";
let role = "Sales"; // the demo bar's role (src/lib/permissions.ts): sales has no margins
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "checkwork-demo-stock" ? { value: stockCookie } : n === "checkwork-demo-role" ? { value: role } : undefined) }),
  headers: async () => ({ get: () => null }),
}));
const { addCarPhotoAction, carPhotoAction, dropPriceAction, undoDropAction, removePrepAction, savePrepAction, bulkStockAction, deleteCarAction, endReservationAction, recordSaleAction, reserveAction, saveCarAction, saveCostAction, setListingAction, toggleSoldAction, undoSaleAction, withdrawnAction } = await import("./actions");
const { claimsStore, costsStore, customersStore, leadsStore, prepStore, reservationsStore, salesStore } = await import("@/lib/admin/collections");
const { carCosts } = await import("@/lib/admin/costs");

const { adminCar, adminCars, saveCar } = await import("@/lib/admin/stock-admin");
const { suggestedDrop } = await import("@/lib/admin/overview");
const { isReduced } = await import("@/lib/stock/types");
const { DEMO_PROFILE } = await import("@/lib/tenancy/profile");

describe("stock synced from DoneDeal", () => {
  beforeEach(() => {
    stockCookie = "donedeal";
    role = "Sales";
  });

  it("still takes the cost, which is the dealer's own, from staff with the margins permission only", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    const form = (v: string) => {
      const f = new FormData();
      f.set("costEur", v);
      return f;
    };
    expect((await saveCostAction(car.id, undefined, form("12345")))?.error).toBeTruthy();
    expect((await costsStore.get(car.id))?.costEur).not.toBe(12345); // no permission, no change
    role = "Finance";
    expect((await saveCostAction(car.id, undefined, form("12345")))?.saved).toBeTruthy(); // saved in place, no redirect
    expect((await costsStore.get(car.id))?.costEur).toBe(12345);
    expect((await saveCostAction(car.id, undefined, form("-500")))?.error).toBe("The amount can't be below zero"); // said, not silently dropped, as euros() says it
    expect((await saveCostAction(car.id, undefined, form("12,500")))?.error).toBe("Enter the cost in whole euros, like 12500.");
    expect((await costsStore.get(car.id))?.costEur).toBe(12345); // a bad figure saves nothing
  });

  it("refuses every write on the server, whatever the page sent", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    await toggleSoldAction(car.id);
    expect((await adminCar(car.id))?.soldAt).toBeUndefined();
    await deleteCarAction(car.id);
    expect(await adminCar(car.id)).toBeDefined();
    const r = await saveCarAction(car.id, undefined, new FormData());
    expect(r?.errors?.make).toMatch(/DoneDeal/);
  });

  it("lets only owners and managers delete a car of our own: sales can still mark it sold", async () => {
    stockCookie = "checkwork";
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    await deleteCarAction(car.id);
    expect(await adminCar(car.id)).toBeDefined(); // Sales: refused
    role = "Manager";
    await expect(deleteCarAction(car.id)).rejects.toThrow(/redirect/);
    expect(await adminCar(car.id)).toBeUndefined();
  });

  it("keeps a sold car's cost and prep when it is deleted, one at a time or in bulk, for the reports", async () => {
    stockCookie = "checkwork";
    role = "Manager";
    const deposits = new Set((await reservationsStore.list()).map((r) => r.carId));
    const [one, two, unsold] = (await adminCars()).filter((c) => !c.soldAt && !c.reserved && !deposits.has(c.id)).slice(-3); // from the end: the other tests take the first ones
    for (const c of [one, two, unsold]) await costsStore.put({ id: c.id, costEur: 7000 });
    for (const c of [one, two]) await salesStore.put({ id: c.id, carTitle: "A car", priceEur: 9000, soldOn: "2026-01-01", createdAt: 0 });
    await expect(deleteCarAction(one.id)).rejects.toThrow(/redirect/);
    const f = new FormData();
    f.set("op", "delete");
    for (const c of [two, unsold]) f.append("ids", c.id);
    expect(await bulkStockAction(f)).toEqual({ changed: 2, skipped: 0 });
    expect((await costsStore.get(one.id))?.costEur).toBe(7000);
    expect((await costsStore.get(two.id))?.costEur).toBe(7000);
    expect(await costsStore.get(unsold.id)).toBeUndefined();
  });

  it("lets sales hide, show and publish a car of our own, never one from DoneDeal", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing)!;
    await setListingAction(car.id, "hidden");
    expect((await adminCar(car.id))?.listing).toBeUndefined(); // DoneDeal: refused
    stockCookie = "checkwork";
    await setListingAction(car.id, "hidden");
    expect((await adminCar(car.id))?.listing).toBe("hidden");
    await setListingAction(car.id, "nonsense");
    expect((await adminCar(car.id))?.listing).toBe("hidden");
    await setListingAction(car.id, "live");
    expect(await adminCar(car.id)).toMatchObject({ listedAt: car.listedAt });
    expect((await adminCar(car.id))?.listing).toBeUndefined();
  });

  it("asks about a car whose DoneDeal ad came down: sold records the sale and shows it as sold, did not sell keeps it hidden", async () => {
    const [a, b] = (await adminCars()).filter((c) => !c.soldAt && !c.listing);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
    for (const c of [a, b]) await saveCar({ ...c, listing: "hidden", takenDownAt: today });
    const sale = Object.entries({ priceEur: "9000", soldOn: today, customerId: (await customersStore.list())[0].id }).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
    await expect(recordSaleAction(a.id, undefined, sale)).rejects.toThrow(/redirect/);
    expect(await adminCar(a.id)).toMatchObject({ soldAt: today });
    expect((await adminCar(a.id))?.listing).toBeUndefined();
    await withdrawnAction(b.id);
    expect(await adminCar(b.id)).toMatchObject({ listing: "hidden" });
    expect((await adminCar(b.id))?.takenDownAt).toBeUndefined();
  });

  it("with our own stock the same press puts a sold car with no sale back on sale, and never marks one sold (#272)", async () => {
    stockCookie = "checkwork";
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    await toggleSoldAction(car.id); // posted by hand on a car for sale: nothing, so a car with a deposit held is never sold this way
    expect((await adminCar(car.id))?.soldAt).toBeUndefined();
    await saveCar({ ...car, soldAt: "2026-01-05" });
    await expect(toggleSoldAction(car.id)).rejects.toThrow(/redirect/);
    expect((await adminCar(car.id))?.soldAt).toBeUndefined();
  });
});

describe("recording a sale", () => {
  const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });

  it("with our own stock, records the sale with a new customer and marks the car sold on the sale's day", async () => {
    stockCookie = "checkwork";
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "15000", soldOn: today, salesperson: "Conor Doyle", customerId: "", name: "Pat Byrne", phone: "+353 83 000 1234" }))).rejects.toThrow(/redirect:\/stock\?view=sold&sale=/);
    const sale = (await salesStore.get(car.id))!;
    expect(sale).toMatchObject({ priceEur: 15000, soldOn: today, salesperson: "Conor Doyle" });
    expect((await customersStore.get(sale.customerId!))?.name).toBe("Pat Byrne");
    expect((await adminCar(car.id))?.soldAt).toBe(today);
    // Back on sale no longer throws a recorded sale away: it is refused, and the sale is undone on its own page instead.
    await toggleSoldAction(car.id);
    expect((await adminCar(car.id))?.soldAt).toBe(today);
  });

  it("with DoneDeal stock, records the sale of a car the sync marked sold, and never marks one sold itself", async () => {
    stockCookie = "donedeal";
    const recorded = new Set((await salesStore.list()).map((x) => x.id)); // changing a recorded sale is for owners and managers
    const sold = (await adminCars()).find((c) => c.soldAt && !recorded.has(c.id))!;
    const customer = (await customersStore.list())[0];
    await expect(recordSaleAction(sold.id, undefined, form({ priceEur: "9000", soldOn: sold.soldAt!, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect((await salesStore.get(sold.id))?.customerId).toBe(customer.id);
    const forSale = (await adminCars()).find((c) => !c.soldAt && !recorded.has(c.id))!;
    await expect(recordSaleAction(forSale.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect((await adminCar(forSale.id))?.soldAt).toBeUndefined(); // the sync marks it, from DoneDeal
  });

  it("records the cover, the trade-in and the lead it came from, which is marked won", async () => {
    stockCookie = "checkwork";
    const recorded = new Set((await salesStore.list()).map((x) => x.id)); // a car with a sale already would be a change of it
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    const customer = (await customersStore.list())[3];
    await leadsStore.put({ id: "lead-sale", type: "enquiry", status: "contacted", name: "Kim", email: "k@example.com", phone: "", message: "", source: "Website", carSlug: car.slug, notes: [], createdAt: 0, followUpOn: today });
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id, tradeReg: "151-D-1234" })))?.errors?.tradeEur).toMatch(/allowance/);
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id, coverMonths: "18" })))?.errors?.coverMonths).toBeTruthy();
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id, coverMonths: "36", tradeReg: "151-d-1234", tradeEur: "2500", leadId: "lead-sale" }))).rejects.toThrow(/redirect/);
    expect(await salesStore.get(car.id)).toMatchObject({ coverMonths: 36, tradeIn: { reg: "151-D-1234", allowanceEur: 2500 }, leadId: "lead-sale" });
    expect(await leadsStore.get("lead-sale")).toMatchObject({ status: "won", followUpOn: undefined, statusBefore: "contacted" }); // Reopen goes back to Contacted
  });
  it("never links a spam lead to a sale, even posted by hand (#56)", async () => {
    stockCookie = "checkwork";
    const recorded = new Set((await salesStore.list()).map((x) => x.id));
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    await leadsStore.put({ id: "lead-spam-sale", type: "enquiry", status: "spam", statusBefore: "new", name: "Bot", email: "", phone: "", message: "", source: "Website", carSlug: car.slug, notes: [], createdAt: 0 });
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: (await customersStore.list())[3].id, leadId: "lead-spam-sale" }))).rejects.toThrow(/redirect/);
    expect((await salesStore.get(car.id))?.leadId).toBeUndefined();
    expect((await leadsStore.get("lead-spam-sale"))?.status).toBe("spam");
  });

  it("lets only owners and managers change a sale already recorded", async () => {
    stockCookie = "checkwork";
    const was = (await salesStore.list()).find((x) => !x.returnedOn && x.customerId)!;
    const changed = form({ priceEur: "1", soldOn: was.soldOn, customerId: was.customerId! });
    role = "Sales";
    expect((await recordSaleAction(was.id, undefined, changed))?.errors?.priceEur).toMatch(/owners and managers/);
    expect((await salesStore.get(was.id))?.priceEur).toBe(was.priceEur);
    role = "Manager";
    await expect(recordSaleAction(was.id, undefined, changed)).rejects.toThrow(/redirect/);
    expect((await salesStore.get(was.id))?.priceEur).toBe(1);
  });

  it("asks the buyer for a review when ticked, once, and never from Change the sale", async () => {
    stockCookie = "checkwork";
    const recorded = new Set((await salesStore.list()).flatMap((x) => [x.id, x.carId]));
    const [car, other] = (await adminCars()).filter((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id));
    const customer = (await customersStore.list()).find((c) => c.email)!;
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect((await salesStore.get(car.id))?.reviewAskedOn).toBeUndefined(); // no tick, no ask
    await expect(recordSaleAction(other.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id, askReview: "on" }))).rejects.toThrow(/redirect/);
    expect((await salesStore.get(other.id))?.reviewAskedOn).toBe(today);
    role = "Manager";
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9100", soldOn: today, customerId: customer.id, askReview: "on" }))).rejects.toThrow(/redirect/);
    expect((await salesStore.get(car.id))?.reviewAskedOn).toBeUndefined(); // Change the sale never asks
    await expect(recordSaleAction(other.id, undefined, form({ priceEur: "9100", soldOn: today, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect((await salesStore.get(other.id))?.reviewAskedOn).toBe(today); // and keeps the day it was asked
    role = "Sales";
  });

  it("says so when the ticked review ask could go to nobody", async () => {
    stockCookie = "checkwork";
    const recorded = new Set((await salesStore.list()).flatMap((x) => [x.id, x.carId]));
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    const customer = (await customersStore.list()).find((c) => c.email)!;
    const ask = await import("@/lib/admin/review-ask");
    vi.spyOn(ask, "askForReview").mockResolvedValueOnce(null);
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id, askReview: "on" }))).rejects.toThrow(`redirect:/stock?view=sold&sale=${car.id}&review=none`);
    expect(await salesStore.get(car.id)).toBeDefined();
  });

  it("saves the sale when the review ask fails, logs the car only and tells staff", async () => {
    stockCookie = "checkwork";
    const recorded = new Set((await salesStore.list()).flatMap((x) => [x.id, x.carId]));
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    const customer = (await customersStore.list()).find((c) => c.email)!;
    const ask = await import("@/lib/admin/review-ask");
    vi.spyOn(ask, "askForReview").mockRejectedValueOnce(new Error("No lead email went out"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id, askReview: "on" }))).rejects.toThrow(`redirect:/stock?view=sold&sale=${car.id}&review=failed`);
    expect(await salesStore.get(car.id)).toBeDefined();
    expect(err).toHaveBeenCalledWith(JSON.stringify({ carId: car.id, outcome: "review-ask-failed" }));
    expect(err.mock.calls.join()).not.toContain(customer.email);
    err.mockRestore();
  });

  it("refuses a missing buyer, a bad price and a day to come, and saves nothing", async () => {
    const recorded = new Set((await salesStore.list()).map((x) => x.id));
    const car = (await adminCars()).find((c) => !c.soldAt && !recorded.has(c.id))!;
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: "" })))?.errors?.name).toMatch(/Choose a customer/);
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: "", name: "Pat" })))?.errors?.phone).toMatch(/phone number or an email/);
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: "-1", soldOn: today, customerId: "" })))?.errors?.priceEur).toBeTruthy();
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: tomorrow, customerId: "", name: "Pat", phone: "1" })))?.errors?.soldOn).toMatch(/passed or today/);
    expect(await salesStore.get(car.id)).toBeUndefined();
  });
});

describe("deposits and undoing a sale", () => {
  const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Europe/Dublin" });
  beforeEach(() => {
    stockCookie = "checkwork";
    role = "Sales";
  });

  it("takes a deposit: the car is reserved, and the sale that follows takes its buyer and ends it as sold", async () => {
    const recorded = new Set((await salesStore.list()).map((x) => x.id)); // a car with a sale already would be a change of it
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    const customer = (await customersStore.list())[1];
    expect((await reserveAction(car.id, undefined, form({ depositEur: String(car.priceEur + 1), method: "Card", paidOn: today, until: inDays(7), customerId: customer.id })))?.errors?.depositEur).toMatch(/more than the price/);
    expect((await reserveAction(car.id, undefined, form({ depositEur: "500", method: "Card", paidOn: today, until: inDays(200), customerId: customer.id })))?.errors?.until).toMatch(/three months/);
    await expect(reserveAction(car.id, undefined, form({ depositEur: "500", method: "Cash", paidOn: today, until: inDays(7), customerId: customer.id }))).rejects.toThrow(/redirect:\/stock\?view=reserved/);
    expect((await adminCar(car.id))?.reserved).toBe(true);
    // A reserved car is not for sale: a second deposit is refused.
    expect((await reserveAction(car.id, undefined, form({ depositEur: "500", method: "Cash", paidOn: today, until: inDays(7), customerId: customer.id })))?.errors?.depositEur).toMatch(/not for sale/);
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: String(car.priceEur), soldOn: today, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect(await salesStore.get(car.id)).toMatchObject({ depositEur: 500 });
    expect((await reservationsStore.list()).find((r) => r.carId === car.id)).toMatchObject({ status: "sold", endedOn: today });
    expect(await adminCar(car.id)).toMatchObject({ soldAt: today });
    expect((await adminCar(car.id))?.reserved).toBeUndefined();
  });

  it("refuses a sale to someone other than the buyer who paid the deposit, until the reservation is ended (#272)", async () => {
    const recorded = new Set((await salesStore.list()).map((x) => x.id));
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    const [, a, b] = await customersStore.list();
    await expect(reserveAction(car.id, undefined, form({ depositEur: "500", method: "Card", paidOn: today, until: inDays(7), customerId: a.id }))).rejects.toThrow(/redirect/);
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: String(car.priceEur), soldOn: today, customerId: b.id })))?.errors?.customerId).toMatch(/End the reservation first/);
    expect((await recordSaleAction(car.id, undefined, form({ priceEur: String(car.priceEur), soldOn: today, name: "New Person", phone: "087 000 0000" })))?.errors?.customerId).toMatch(/End the reservation first/);
    expect(await salesStore.get(car.id)).toBeUndefined();
    expect((await reservationsStore.list()).find((r) => r.carId === car.id)).toMatchObject({ status: "held" });
    expect((await customersStore.list()).some((c) => c.name === "New Person")).toBe(false); // refused before a customer is made
  });

  it("moves the day the car was marked sold when the sale's day is changed, so it counts in one month (#272)", async () => {
    const recorded = new Set((await salesStore.list()).flatMap((x) => [x.id, x.carId]));
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !recorded.has(c.id))!;
    const customer = (await customersStore.list())[0];
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: inDays(-3), customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect(await adminCar(car.id)).toMatchObject({ soldAt: inDays(-3) });
    role = "Owner";
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "9000", soldOn: today, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect(await salesStore.get(car.id)).toMatchObject({ soldOn: today });
    expect(await adminCar(car.id)).toMatchObject({ soldAt: today });
  });

  it("lets only owners and managers end a reservation, with the deposit refunded or kept", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved)!;
    await expect(reserveAction(car.id, undefined, form({ depositEur: "1000", method: "Card", paidOn: today, until: inDays(3), name: "Sam Reid", phone: "+353 83 000 9999" }))).rejects.toThrow(/redirect/);
    expect((await endReservationAction(car.id, undefined, form({ outcome: "refunded", refundEur: "1000" })))?.errors?.outcome).toMatch(/owners and managers/);
    role = "Manager";
    await deleteCarAction(car.id);
    expect(await adminCar(car.id)).toBeDefined(); // not while a deposit is held on it
    expect((await endReservationAction(car.id, undefined, form({ outcome: "refunded", refundEur: "1500" })))?.errors?.refundEur).toMatch(/deposit was/);
    await expect(endReservationAction(car.id, undefined, form({ outcome: "refunded", refundEur: "800" }))).rejects.toThrow(/redirect/);
    expect((await reservationsStore.list()).find((r) => r.carId === car.id)).toMatchObject({ status: "refunded", refundEur: 800 });
    expect((await adminCar(car.id))?.reserved).toBeUndefined();
  });

  it("never ends a reservation a sale took at the same moment (#271)", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved)!;
    await expect(reserveAction(car.id, undefined, form({ depositEur: "700", method: "Card", paidOn: today, until: inDays(3), name: "Una Ryan", phone: "+353 83 000 7777" }))).rejects.toThrow(/redirect/);
    role = "Manager";
    // The sale lands between this action's read and its write: the update sees the reservation as sold.
    const update = reservationsStore.update.bind(reservationsStore);
    vi.spyOn(reservationsStore, "update").mockImplementationOnce((id, fn) => update(id, (r) => fn({ ...r, status: "sold", endedOn: today })));
    expect((await endReservationAction(car.id, undefined, form({ outcome: "kept" })))?.errors?.outcome).toMatch(/no deposit/);
    expect((await reservationsStore.list()).filter((r) => r.carId === car.id).at(-1)).toMatchObject({ status: "sold", depositEur: 700 });
    vi.restoreAllMocks();
  });

  it("undoes a sale and keeps its record: a car brought back comes back hidden, and the reports leave the sale out", async () => {
    const sold = new Set((await salesStore.list()).flatMap((x) => [x.id, x.carId])); // a car with no sale, live or undone, before
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing && !c.reserved && !sold.has(c.id))!;
    const customer = (await customersStore.list())[2];
    await expect(recordSaleAction(car.id, undefined, form({ priceEur: "12000", soldOn: today, customerId: customer.id }))).rejects.toThrow(/redirect/);
    expect((await undoSaleAction(car.id, undefined, form({ kind: "returned", returnedOn: today, refundEur: "12000", reason: "Gearbox fault" })))?.errors?.kind).toMatch(/owners and managers/);
    await claimsStore.put({ id: "claim-on-undone", saleId: car.id, carId: car.id, carTitle: "x", openedOn: today, fault: "x", inCover: true, status: "open", notes: [], createdAt: 0 });
    role = "Owner";
    expect((await undoSaleAction(car.id, undefined, form({ kind: "returned", returnedOn: today, refundEur: "12000" })))?.errors?.reason).toMatch(/why/);
    expect((await undoSaleAction(car.id, undefined, form({ kind: "returned", returnedOn: today, refundEur: "13000", reason: "x" })))?.errors?.refundEur).toMatch(/sold for/);
    await expect(undoSaleAction(car.id, undefined, form({ kind: "returned", returnedOn: today, refundEur: "12000", reason: "Gearbox fault" }))).rejects.toThrow(/redirect:\/stock\?view=hidden/);
    expect(await salesStore.get(car.id)).toBeUndefined(); // the car's id is free for the next sale
    const undone = (await salesStore.list()).find((s) => s.carId === car.id)!;
    expect((await claimsStore.get("claim-on-undone"))?.saleId).toBe(undone.id); // its claim moved with it
    expect((await salesStore.list()).find((s) => s.carId === car.id)).toMatchObject({ kind: "returned", refundEur: 12000, reason: "Gearbox fault", customerId: customer.id, returnedOn: today });
    expect(await adminCar(car.id)).toMatchObject({ listing: "hidden" });
    expect((await adminCar(car.id))?.soldAt).toBeUndefined();
  });
});

describe("prep costs", () => {
  const form = (o: Record<string, string>) => Object.entries(o).reduce((f, [k, v]) => (f.set(k, v), f), new FormData());
  it("only staff who see margins add a line; a bad one is refused; each counts in the car's whole cost, and can be removed", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    const before = (await prepStore.get(car.id))?.lines.length ?? 0;
    role = "Sales";
    expect((await savePrepAction(car.id, null, undefined, form({ kind: "Tyres", eur: "300" })))?.errors?.kind).toMatch(/margins/);
    role = "Finance";
    expect(Object.keys((await savePrepAction(car.id, null, undefined, form({ kind: "Wheels", eur: "0" })))?.errors ?? {}).sort()).toEqual(["eur", "kind"]);
    expect((await prepStore.get(car.id))?.lines.length ?? 0).toBe(before);
    await costsStore.put({ id: car.id, costEur: 10000 });
    const was = (await carCosts()).get(car.id)!;
    expect((await savePrepAction(car.id, null, undefined, form({ kind: "Tyres", eur: "300", note: "Two fronts" })))?.saved).toBeTruthy();
    expect((await carCosts()).get(car.id)).toEqual({ purchase: 10000, prep: was.prep + 300, claims: 0, total: was.total + 300 });
    const line = (await prepStore.get(car.id))!.lines.at(-1)!;
    // A change keeps the line (its `at`) and moves the total; a line removed meanwhile is not brought back.
    expect((await savePrepAction(car.id, line.at, undefined, form({ kind: "Tyres", eur: "350" })))?.saved).toBeTruthy();
    expect((await prepStore.get(car.id))!.lines.find((l) => l.at === line.at)).toEqual({ kind: "Tyres", eur: 350, at: line.at });
    expect((await carCosts()).get(car.id)!.total).toBe(was.total + 350);
    expect((await savePrepAction(car.id, 1, undefined, form({ kind: "Tyres", eur: "350" })))?.errors?.kind).toMatch(/removed/);
    await removePrepAction(car.id, line.at);
    expect((await carCosts()).get(car.id)!.total).toBe(was.total);
  });

  it("keeps both lines when two people add one at the same moment (#271)", async () => {
    role = "Finance";
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    const before = (await prepStore.get(car.id))?.lines.length ?? 0;
    await Promise.all([savePrepAction(car.id, null, undefined, form({ kind: "Tyres", eur: "300" })), savePrepAction(car.id, null, undefined, form({ kind: "Valet", eur: "80" }))]);
    expect((await prepStore.get(car.id))!.lines.slice(before).map((l) => l.kind).sort()).toEqual(["Tyres", "Valet"]);
  });
});

describe("several cars at once", () => {
  const form = (ids: string[], op: string, more: Record<string, string> = {}) => {
    const f = new FormData();
    for (const id of ids) f.append("ids", id);
    f.set("op", op);
    for (const [k, v] of Object.entries(more)) f.set(k, v);
    return f;
  };
  beforeEach(() => {
    stockCookie = "checkwork";
    role = "Sales";
  });

  it("drops the price of each car for sale, keeps the earlier price, and leaves sold cars as they were", async () => {
    const [a, b] = (await adminCars()).filter((c) => !c.soldAt && !c.reserved);
    const sold = (await adminCars()).find((c) => c.soldAt)!;
    expect(await bulkStockAction(form([a.id, b.id, sold.id, "999999"], "price", { amount: "500", unit: "eur" }))).toEqual({ changed: 2, skipped: 2 });
    expect((await adminCar(a.id))!.priceEur).toBe(a.priceEur - 500);
    // Recorded in its price list; no earlier price shown, as its list does not reach back 30 days yet (#281).
    expect((await adminCar(a.id))!.wasPriceEur).toBeUndefined();
    expect((await adminCar(a.id))!.priceHistory?.at(-1)?.eur).toBe(a.priceEur - 500);
    expect((await adminCar(sold.id))!.priceEur).toBe(sold.priceEur);
    expect(await bulkStockAction(form([a.id], "price", { amount: "80", unit: "pct" }))).toEqual({ error: expect.any(String) });
  });

  it("marks cars sold, but not one with a deposit held", async () => {
    const [a, b] = (await adminCars()).filter((c) => !c.soldAt && !c.reserved);
    await reservationsStore.put({ id: "res-bulk", carId: b.id, status: "held" } as never);
    expect(await bulkStockAction(form([a.id, b.id], "sold"))).toEqual({ changed: 1, skipped: 1 });
    expect((await adminCar(a.id))!.soldAt).toBeTruthy();
    expect((await adminCar(b.id))!.soldAt).toBeUndefined();
    await reservationsStore.remove("res-bulk");
  });

  it("deletes for owners and managers only, and never on DoneDeal stock", async () => {
    const [a] = (await adminCars()).filter((c) => !c.soldAt && !c.reserved);
    expect(await bulkStockAction(form([a.id], "delete"))).toEqual({ error: expect.any(String) });
    expect(await adminCar(a.id)).toBeDefined();
    stockCookie = "donedeal";
    role = "Owner";
    expect(await bulkStockAction(form([a.id], "delete"))).toEqual({ error: expect.any(String) });
    stockCookie = "checkwork";
    expect(await bulkStockAction(form([a.id], "delete"))).toEqual({ changed: 1, skipped: 0 });
    expect(await adminCar(a.id)).toBeUndefined();
  });

  it("refuses ids that are not car ids and an unknown change", async () => {
    expect(await bulkStockAction(form(["../x"], "sold"))).toEqual({ error: expect.any(String) });
    expect(await bulkStockAction(form(["4710001"], "paint"))).toEqual({ error: expect.any(String) });
    expect(await bulkStockAction(form([], "sold"))).toEqual({ error: expect.any(String) });
  });
});

describe("the suggested price drop on old stock", () => {
  // A car for sale made old stock here, so the test never depends on the seed's dates.
  const oldCar = async () => {
    const deposits = new Set((await reservationsStore.list()).map((r) => r.carId));
    const c = (await adminCars()).find((c) => !c.soldAt && !c.reserved && !c.listing && c.priceEur > 1000 && !isReduced(c) && !deposits.has(c.id))!;
    await saveCar({ ...c, listedAt: "2026-01-01" });
    expect(suggestedDrop((await adminCar(c.id))!, DEMO_PROFILE.rules)).toBeTruthy();
    return (await adminCar(c.id))!;
  };

  it("is applied by owners and managers only, from the price the button showed, and undone back to the price it was", async () => {
    stockCookie = "checkwork";
    role = "Sales";
    const car = await oldCar();
    const to = suggestedDrop(car, DEMO_PROFILE.rules)!.priceEur;
    expect(await dropPriceAction(car.id, car.priceEur)).toEqual({ error: expect.stringMatching(/owners and managers/) });
    expect((await adminCar(car.id))!.priceEur).toBe(car.priceEur); // Sales: refused on the server
    role = "Manager";
    expect(await dropPriceAction(car.id, car.priceEur + 1)).toEqual({ error: expect.any(String) }); // the price changed since the page
    expect(await dropPriceAction(car.id, car.priceEur)).toBeUndefined();
    // Recorded; shown as a plain price, as the car's price list does not reach back 30 days yet (#281).
    expect((await adminCar(car.id))!).toMatchObject({ priceEur: to, priceHistory: [expect.objectContaining({ eur: car.priceEur }), expect.objectContaining({ eur: to })] });
    expect((await adminCar(car.id))!.wasPriceEur).toBeUndefined();
    expect(await dropPriceAction(car.id, car.priceEur)).toEqual({ error: expect.any(String) }); // never taken twice
    expect(suggestedDrop((await adminCar(car.id))!, DEMO_PROFILE.rules)).toBeNull(); // and not offered again straight after
    role = "Sales";
    expect(await undoDropAction(car.id, car.priceEur, car.wasPriceEur ?? 0, to)).toEqual({ error: expect.any(String) });
    role = "Owner";
    expect(await undoDropAction(car.id, car.priceEur, car.wasPriceEur ?? 0, to)).toBeUndefined();
    expect((await adminCar(car.id))!.priceEur).toBe(car.priceEur);
    expect((await adminCar(car.id))!.wasPriceEur).toBe(car.wasPriceEur);
  });

  it("is never applied to synced stock: the price changes on DoneDeal", async () => {
    stockCookie = "donedeal";
    role = "Owner";
    const car = await oldCar();
    expect(await dropPriceAction(car.id, car.priceEur)).toEqual({ error: expect.stringMatching(/DoneDeal/) });
    expect((await adminCar(car.id))!.priceEur).toBe(car.priceEur);
  });
});

describe("a car's photos", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const photo = (bytes: Uint8Array = JPEG, width = "1600", height = "1200") => {
    const f = new FormData();
    f.set("photo", new Blob([bytes as BlobPart], { type: "image/jpeg" }));
    f.set("width", width);
    f.set("height", height);
    return f;
  };
  beforeEach(() => {
    stockCookie = "checkwork";
    role = "Sales";
  });

  it("adds a JPEG to the end, makes it the main photo, and removes it", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt && c.photos.length > 0)!;
    expect(await addCarPhotoAction(car.id, photo())).toEqual({});
    const added = (await adminCar(car.id))!.photos.at(-1)!;
    expect(added).toMatchObject({ width: 1600, height: 1200 });
    expect(added.src.startsWith("data:image/jpeg;base64,")).toBe(true); // no bucket in tests
    await carPhotoAction(car.id, added.src, "first");
    expect((await adminCar(car.id))!.photos[0].src).toBe(added.src);
    await carPhotoAction(car.id, added.src, "remove");
    expect((await adminCar(car.id))!.photos).toEqual(car.photos);
  });

  it("refuses what is not a JPEG, a silly size, too many photos, and DoneDeal stock", async () => {
    const car = (await adminCars()).find((c) => !c.soldAt)!;
    expect((await addCarPhotoAction(car.id, photo(new TextEncoder().encode("<svg onload=x>")))).error).toBeTruthy();
    expect((await addCarPhotoAction(car.id, photo(JPEG, "0"))).error).toBeTruthy();
    expect((await addCarPhotoAction("999999", photo())).error).toBeTruthy();
    await saveCar({ ...car, photos: Array.from({ length: 20 }, (_, i) => ({ src: `/stock/x/${i}.jpg`, width: 1, height: 1 })) });
    expect((await addCarPhotoAction(car.id, photo())).error).toMatch(/20 photos/);
    await saveCar(car);
    stockCookie = "donedeal";
    expect((await addCarPhotoAction(car.id, photo())).error).toBeTruthy();
    await carPhotoAction(car.id, car.photos[0]?.src ?? "", "remove");
    expect((await adminCar(car.id))!.photos).toEqual(car.photos);
  });
});

describe("the car form, saved after the car changed elsewhere", () => {
  beforeEach(() => {
    stockCookie = "checkwork";
    role = "Sales";
  });
  const form = (c: Car, at: number, priceEur: number) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ make: c.make, model: c.model, year: c.year, priceEur, at })) f.set(k, String(v));
    return f;
  };

  it("is refused, saving nothing, when the car changed since the form opened; opened again, it saves", async () => {
    const { adminCarAt } = await import("@/lib/admin/stock-admin");
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing)!;
    const opened = (await adminCarAt(car.id))!;
    await setListingAction(car.id, "hidden", "live"); // Hide, in another tab
    expect(await saveCarAction(car.id, undefined, form(car, opened.at, 1234))).toEqual({ errors: { stale: "This car changed since you opened it. Reload to see the latest." } });
    expect(await adminCar(car.id)).toMatchObject({ listing: "hidden", priceEur: car.priceEur });
    const reloaded = (await adminCarAt(car.id))!;
    await expect(saveCarAction(car.id, undefined, form(car, reloaded.at, 1234))).rejects.toThrow(/redirect/);
    expect(await adminCar(car.id)).toMatchObject({ listing: "hidden", priceEur: 1234 }); // the price saved, and the hide kept
  });

  it("asked to stay (a part edited on the car's page, #223), saves and says so instead of going to the list", async () => {
    const { adminCarAt } = await import("@/lib/admin/stock-admin");
    const car = (await adminCars()).find((c) => !c.soldAt && !c.listing)!;
    const f = form(car, (await adminCarAt(car.id))!.at, 4321);
    f.set("stay", "1");
    expect((await saveCarAction(car.id, undefined, f))?.saved).toBeTruthy();
    expect(await adminCar(car.id)).toMatchObject({ priceEur: 4321 });
  });

  it("drops the car's history check when its reg is corrected, never another car's NCT for a reminder (#171)", async () => {
    const { adminCarAt } = await import("@/lib/admin/stock-admin");
    const { carHistoryStore } = await import("@/lib/history");
    const car = (await adminCars()).find((c) => !c.soldAt && c.reg)!;
    await carHistoryStore.put({ id: car.id, history: { reg: car.reg!, checkedOn: "2026-11-01", financeOwed: false, mileage: [], mileageOff: false, imported: false, nctExpiry: "2027-05-01" } });
    const save = async (reg: string) => {
      const f = form(car, (await adminCarAt(car.id))!.at, car.priceEur);
      f.set("reg", reg);
      await expect(saveCarAction(car.id, undefined, f)).rejects.toThrow(/redirect/);
    };
    await save(car.reg!);
    expect(await carHistoryStore.get(car.id)).toBeDefined(); // the same plate keeps it
    await save(car.reg!.replace(/-/g, " ").toLowerCase());
    expect(await carHistoryStore.get(car.id)).toBeDefined(); // and so does the same plate typed with other spacing (a paid check)
    await save("191-D-99999");
    expect(await carHistoryStore.get(car.id)).toBeUndefined();
  });
});

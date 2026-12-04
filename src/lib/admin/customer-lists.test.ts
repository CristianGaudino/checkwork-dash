import { describe, expect, it } from "vitest";
import type { Customer, Sale, StockAlert } from "./collections";
import { customerQuery, filterAlerts, filterCustomers, lastPurchases, sortCustomers } from "./customer-lists";
import { runQuery } from "./docs-query";

const people = [
  { id: "1", name: "Aoife Byrne", email: "aoife@x.example", phone: "087 1", source: "Website", marketingConsent: true },
  { id: "2", name: "Conor Hayes", email: "conor@x.example", phone: "086 2", source: "Phone", marketingConsent: false },
] as unknown as Customer[];
const alerts = [
  { id: "a", email: "a@x.example", criteria: "Ford Focus", kind: "price-drop", active: true, createdAt: 1 },
  { id: "b", email: "b@x.example", criteria: "Kia", kind: "back-in-stock", active: false, createdAt: 2 },
] as StockAlert[];
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("the customer lists, as the page and its export filter them", () => {
  it("customers: search on name, email or phone; source and marketing consent", () => {
    expect(ids(filterCustomers(people, {}))).toEqual(["1", "2"]);
    expect(ids(filterCustomers(people, { q: " CONOR " }))).toEqual(["2"]);
    expect(ids(filterCustomers(people, { q: "087" }))).toEqual(["1"]);
    expect(ids(filterCustomers(people, { source: "Phone" }))).toEqual(["2"]);
    expect(ids(filterCustomers(people, { consent: "true" }))).toEqual(["1"]);
    expect(filterCustomers(people, { source: "Nowhere" })).toEqual([]);
  });
  it("stock alerts: search on email or car, the kind, active or paused", () => {
    expect(ids(filterAlerts(alerts, { q: "focus" }))).toEqual(["a"]);
    expect(ids(filterAlerts(alerts, { kind: "back-in-stock" }))).toEqual(["b"]);
    expect(ids(filterAlerts(alerts, { state: "active" }))).toEqual(["a"]);
    expect(ids(filterAlerts(alerts, { state: "paused" }))).toEqual(["b"]);
  });
  it("customers: the Order, last contact first, by name, or bought most recently with nothing bought last; a returned car does not count", () => {
    const three = [
      { id: "1", name: "conor", lastContactAt: 3 },
      { id: "2", name: "Aoife", lastContactAt: 1 },
      { id: "3", name: "Brian", lastContactAt: 2 },
    ] as Customer[];
    const sales = [
      { customerId: "2", carTitle: "Ford Focus", soldOn: "2026-01-02" },
      { customerId: "2", carTitle: "Kia Ceed", soldOn: "2026-03-04" },
      { customerId: "3", carTitle: "VW Golf", soldOn: "2026-02-01" },
      { customerId: "1", carTitle: "Toyota Yaris", soldOn: "2026-05-01", returnedOn: "2026-05-03" },
    ] as Sale[];
    const bought = lastPurchases(sales);
    expect(bought.get("2")).toEqual({ car: "Kia Ceed", on: "2026-03-04" });
    expect(bought.has("1")).toBe(false);
    expect(ids(sortCustomers(three, undefined, bought))).toEqual(["1", "3", "2"]);
    expect(ids(sortCustomers(three, "name", bought))).toEqual(["2", "3", "1"]);
    expect(ids(sortCustomers(three, "bought", bought))).toEqual(["2", "3", "1"]);
  });
});

describe("customerQuery: the list as a read of the store (#276)", () => {
  const many = [...people, { id: "3", name: "Niamh", email: "", phone: "", source: "Website" }, { id: "4", name: "Seán", email: "", phone: "", source: "Phone", marketingConsent: true }].map((c, i) => ({ ...c, lastContactAt: [3, 1, 3, 9][i] })) as Customer[];
  it.each([{}, { source: "Website" }, { consent: "true" }, { consent: "false" }, { source: "Phone", consent: "true" }, { sort: "last" }])("%o reads what filterCustomers and Order give", (sp) => {
    const q = customerQuery(sp)!;
    expect(ids(runQuery(many, q))).toEqual(ids(sortCustomers(filterCustomers(many, sp), sp.sort, new Map())));
  });
  it("leaves a search, another order or an unknown consent to the whole list", () => {
    for (const sp of [{ q: "ao" }, { sort: "name" }, { sort: "bought" }, { consent: "maybe" }]) expect(customerQuery(sp)).toBeNull();
  });
});

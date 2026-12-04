import { describe, expect, it } from "vitest";
import { DEALER_NAV, DEFAULT_OPEN, QUICK_ADDS, menuItems, navGroups, openGroupsCookie, parseOpenGroups, shownTo, tabSplit } from "./nav";
import { ROLES } from "@/lib/permission-rules";

describe("the sidebar's groups", () => {
  it("puts Overview and the everyday places on their own, then each heading with the items under it, every item once", () => {
    const { top, groups } = navGroups(DEALER_NAV);
    expect(top.map((i) => i.label)).toEqual(["Overview", "Leads", "Test drives", "Stock", "Marketing"]);
    expect(groups.map((g) => g.name)).toEqual(["Customers", "Results", "Settings and help"]);
    expect(groups[0].items.map((i) => i.label)).toEqual(["Customers", "Warranty", "Reviews"]);
    expect(groups[2].items.map((i) => i.label)).not.toContain("WhatsApp"); // a channel in Settings now (#142), not a place
    expect(top.length + groups.reduce((n, g) => n + g.items.length, 0)).toBe(DEALER_NAV.length);
  });
  it("keeps a heading when a role filters out its first item", () => {
    const { groups } = navGroups(DEALER_NAV.filter((i) => i.href !== "/results"));
    expect(groups.map((g) => g.name)).toContain("Results");
  });
  it("has Results, with Margins under it, and Website; Results is marked on the old addresses it replaced (#250)", () => {
    const results = (items: typeof DEALER_NAV) => navGroups(menuItems(items, 1)).groups.find((g) => g.name === "Results")!.items.map((i) => `${i.label} ${i.href}`);
    expect(results(DEALER_NAV)).toEqual(["Results /results", "Margins /margins", "Website /analytics"]);
    expect(DEALER_NAV.find((i) => i.href === "/results")!.also).toEqual(["/reports", "/monthly-report"]);
  });
  it("shows Switch dealer only to someone at two or more dealers, with its own icon", () => {
    expect(menuItems(DEALER_NAV, 1).some((i) => i.href === "/dealers")).toBe(false);
    const sw = menuItems(DEALER_NAV, 2).at(-1)!;
    expect(sw).toMatchObject({ href: "/dealers", label: "Switch dealer", group: "Settings and help" });
    expect(sw.icon).not.toBe("home");
  });
});

describe("which groups are open", () => {
  it("starts with Customers open, and reads back what was saved, an empty choice included", () => {
    expect(parseOpenGroups(undefined)).toEqual(DEFAULT_OPEN);
    expect(DEFAULT_OPEN).toEqual(["Customers"]);
    const saved = openGroupsCookie(["Customers", "Results"]).split(";")[0].split("=")[1];
    expect(parseOpenGroups(saved)).toEqual(["Customers", "Results"]);
    expect(parseOpenGroups("")).toEqual([]);
    expect(parseOpenGroups("%E0%A4%A")).toEqual(DEFAULT_OPEN); // does not decode
  });
});

describe("who sees what", () => {
  const adds = (role: (typeof ROLES)[number], source: "checkwork" | "donedeal") => QUICK_ADDS.filter(shownTo(role, source)).map((i) => i.label);
  it("gives every role the four quick adds, and no Add a car when the stock is synced", () => {
    for (const role of ROLES) {
      expect(adds(role, "checkwork")).toEqual(["Add a lead", "Add a car", "Book a test drive", "New post"]);
      expect(adds(role, "donedeal")).toEqual(["Add a lead", "Book a test drive", "New post"]);
    }
  });
  it("leaves out what needs a permission the role lacks, as the menu does", () => {
    const margins = DEALER_NAV.find((i) => i.href === "/margins")!;
    expect(shownTo("Sales", "checkwork")(margins)).toBe(false);
    expect(shownTo("Finance", "checkwork")(margins)).toBe(true);
    expect(shownTo(null, "checkwork")(margins)).toBe(false);
  });
});

describe("the tab bar on a phone (#300)", () => {
  it("has Overview, Leads and Test drives, with Stock in More, the same for every dealer", () => {
    const { tabs, more } = tabSplit(DEALER_NAV);
    expect(tabs.map((i) => i.label)).toEqual(["Overview", "Leads", "Test drives"]);
    expect(more.map((i) => i.label).slice(0, 2)).toEqual(["Stock", "Marketing"]);
    expect(tabs.length + more.length).toBe(DEALER_NAV.length);
  });
});

import { roleCan, type Permission, type Role } from "@/lib/permission-rules";
import type { StockSource } from "@/lib/stock-source-rules";

// The dealer area's navigation, as data. `permission` hides an entry (and the page refuses) unless the dealer has it (src/lib/permissions.ts).
// `icon` names a line icon (AdminNav maps it), so this file stays plain data the tests can import. `group` is the menu block an item sits in:
// every item names its own, so a role that cannot see the first item of a group still sees the rest under the right heading.
export type NavIcon = "home" | "inbox" | "car" | "calendar" | "users" | "megaphone" | "chart" | "percent" | "star" | "cog" | "history" | "report" | "shield" | "wrench" | "receipt" | "help" | "swap";
// `ours`: only for a dealer whose stock is kept here (not on DoneDeal).
// `also`: other pages that are this place in the menu (a view of it at its own address), so the menu marks it there too.
// `short`: the tab bar's word on the narrowest phone (under 360px), where the label does not fit its slot.
export type NavItem = { href: string; label: string; icon: NavIcon; group?: string; permission?: Permission; ours?: true; also?: string[]; short?: string };

export const DEALER_NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: "home", also: ["/to-do"] },
  // The places staff use all day stand alone at the top, never folded away.
  { href: "/leads", label: "Leads", icon: "inbox" },
  { href: "/test-drives", label: "Test drives", icon: "calendar", short: "Drives" },
  { href: "/stock", label: "Stock", icon: "car" },
  { href: "/marketing", label: "Marketing", icon: "megaphone" },
  { href: "/customers", label: "Customers", icon: "users", group: "Customers" },
  { href: "/aftersales", label: "Warranty", icon: "wrench", group: "Customers" },
  { href: "/reviews", label: "Reviews", icon: "star", group: "Customers" },
  // Results (#223, #250): Reports and the monthly report were folded into it, and their old addresses open it. Website keeps its address.
  { href: "/results", label: "Results", icon: "report", group: "Results", permission: "reports", also: ["/reports", "/monthly-report"] },
  { href: "/margins", label: "Margins", icon: "percent", group: "Results", permission: "margins" },
  { href: "/analytics", label: "Website", icon: "chart", group: "Results" },
  { href: "/settings", label: "Settings", icon: "cog", group: "Settings and help" },
  { href: "/help", label: "Help", icon: "help", group: "Settings and help" },
  { href: "/billing", label: "Billing", icon: "receipt", group: "Settings and help", permission: "billing" },
  { href: "/activity", label: "Activity", icon: "history", group: "Settings and help", permission: "activity" },
  { href: "/data-requests", label: "Data requests", icon: "shield", group: "Settings and help", permission: "data" },
];

// The quick adds: the Overview's header jobs, which on a phone sit behind the tab bar's + instead.
export const QUICK_ADDS: NavItem[] = [
  { href: "/leads/new", label: "Add a lead", icon: "inbox" }, // first: a phone call or a walk-in is the floor's everyday job (#294)
  { href: "/stock/new", label: "Add a car", icon: "car", ours: true }, // synced stock is added on the listing site
  { href: "/test-drives/new", label: "Book a test drive", icon: "calendar" },
  { href: "/marketing/new", label: "New post", icon: "megaphone" },
];

// Whether one person sees an entry, in the menu or among the quick adds: the permission it needs, and stock kept here for one that is `ours`.
export const shownTo = (role: Role | null, source: StockSource) => (i: NavItem) => (!i.permission || roleCan(role, i.permission)) && !(i.ours && source === "donedeal");

// The tab bar on a phone: the places staff go all day, either side of the + (two each side, so it is dead centre). Test drives, not Stock
// (#300): drives happen every day, and synced stock is changed on the listing site. One bar for every dealer (one system, no modules):
// Stock is one tap away in More. `more`: the rest, for the More sheet, in the menu's order.
export const TABS = ["/", "/leads", "/test-drives"];
export const tabSplit = (items: NavItem[]) => ({ tabs: items.filter((i) => TABS.includes(i.href)), more: items.filter((i) => !TABS.includes(i.href)) });

// The menu for one person, from the entries they may have: one entry per name, the first, and Switch
// dealer only for someone at two or more dealers.
export const menuItems = (allowed: NavItem[], dealers: number): NavItem[] => [
  ...allowed.filter((i, k) => allowed.findIndex((j) => j.label === i.label) === k),
  ...(dealers > 1 ? [{ href: "/dealers", label: "Switch dealer", icon: "swap", group: "Settings and help" } as const] : []),
];

// The sidebar's groups: the items with no group stand alone on top (Overview and the everyday places), then each group with its items, in the menu's order.
export type NavGroup = { name: string; items: NavItem[] };
export function navGroups(items: NavItem[]): { top: NavItem[]; groups: NavGroup[] } {
  const groups: NavGroup[] = [];
  for (const it of items) {
    if (!it.group) continue;
    let g = groups.find((x) => x.name === it.group);
    if (!g) groups.push((g = { name: it.group, items: [] }));
    g.items.push(it);
  }
  return { top: items.filter((i) => !i.group), groups };
}

// Which groups are open in the sidebar, kept in a cookie so the page is drawn that way from the server (no jump after it loads). Customers,
// the next most used after the places on top, is open until they close it.
export const NAV_COOKIE = "checkwork-demo-nav";
export const DEFAULT_OPEN = ["Customers"];
// The browser can send anything back: a value that does not decode is the default, never an error that takes the dashboard down.
export function parseOpenGroups(v: string | undefined): string[] {
  if (v === undefined) return DEFAULT_OPEN;
  try {
    return decodeURIComponent(v).split("|").filter(Boolean).slice(0, 10);
  } catch {
    return DEFAULT_OPEN;
  }
}
export const openGroupsCookie = (open: string[]) => `${NAV_COOKIE}=${encodeURIComponent(open.join("|"))}; path=/; max-age=31536000; samesite=lax`;

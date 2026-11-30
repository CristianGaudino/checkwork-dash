"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { navGroups, openGroupsCookie, type NavGroup, type NavIcon, type NavItem } from "@/lib/admin/nav";
import { Sheet, leaveSheet } from "@/components/Sheet";
import { CalendarIcon, CarIcon, ChartIcon, ChevronDownIcon, CogIcon, HistoryIcon, ReportIcon, ReceiptIcon, HelpIcon, ShieldCheckIcon, SwapIcon, WrenchIcon, HomeIcon, InboxIcon, MegaphoneIcon, MenuIcon, PercentIcon, PlusIcon, StarIcon, UsersIcon } from "@/components/stock/icons";
import { NEW_TAB, press } from "@/components/ui";
import { useDealerFacts } from "@/components/DealerFacts";
import { LinkPending } from "./LinkPending";

const ICONS: Record<NavIcon, typeof HomeIcon> = { home: HomeIcon, inbox: InboxIcon, car: CarIcon, calendar: CalendarIcon, users: UsersIcon, megaphone: MegaphoneIcon, chart: ChartIcon, percent: PercentIcon, star: StarIcon, cog: CogIcon, history: HistoryIcon, report: ReportIcon, shield: ShieldCheckIcon, wrench: WrenchIcon, receipt: ReceiptIcon, help: HelpIcon, swap: SwapIcon };

// The four places staff go all day: the tab bar on a phone shows these, and More opens the rest.
const TABS = ["/", "/leads", "/test-drives", "/stock"];

const OPEN_MS = 200; // the groups' ease, duration-200 below

// Kept for the next page the server draws (src/app/layout.tsx reads it).
const saveOpenGroups = (open: string[]) => {
  document.cookie = openGroupsCookie(open);
};

// The dealer area's navigation (docs/mobile-navigation.md). From 1024px a sidebar: Overview and the everyday places, then the groups, each folding open and shut
// under its heading. Under 1024px a tab bar at the foot of the screen. The current section is marked in both.
export function AdminNav({ items, adds, label, openGroups }: { items: NavItem[]; adds: NavItem[]; label: string; openGroups: string[] }) {
  const path = usePathname();
  // The first item is the area's home, so it matches only itself; the others match their whole branch, and the pages they are `also`.
  const at = (href: string) => (href === items[0]?.href ? path === href : path === href || path.startsWith(href + "/"));
  const current = (it: NavItem) => at(it.href) || !!it.also?.some(at);
  const { top, groups } = navGroups(items);
  const here = groups.find((g) => g.items.some(current))?.name;
  // Open: the groups the person left open (the cookie), and the one holding the page they are on. Arriving in a closed group opens it,
  // set while rendering (not in an effect), so it is never drawn shut first.
  const [open, setOpen] = useState(() => new Set(here ? [...openGroups, here] : openGroups));
  const [seen, setSeen] = useState(here);
  if (here !== seen) {
    setSeen(here);
    if (here && !open.has(here)) setOpen(new Set([...open, here]));
  }
  const toggle = (name: string) => {
    const next = new Set(open);
    if (!next.delete(name)) next.add(name);
    setOpen(next);
    saveOpenGroups([...next]);
  };
  // The page you are on is always in view in the menu, even when every group is open on a short screen. Once its group has eased open
  // (OPEN_MS), so the place is measured where the link ends up.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const t = setTimeout(() => nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }), OPEN_MS + 20);
    return () => clearTimeout(t);
  }, [path]);
  return (
    <>
      {/* Overview and the everyday places stay put; on a short screen (a 1280x800 laptop) only the groups under them scroll. On a very short
          one (under about 460px) the groups keep 6rem and the whole sidebar scrolls instead (AdminShell). contain-size: the groups'
          own height never counts toward the nav's, so the nav fills the space left and only grows past it for that 6rem. */}
      <nav ref={nav} aria-label={label} className="group/nav hidden flex-1 flex-col px-3 lg:flex">
        <div className="flex shrink-0 flex-col gap-0.5">
          {top.map((it) => (
            <NavLink key={it.href} item={it} on={current(it)} />
          ))}
        </div>
        {groups.length > 0 && <div aria-hidden className="mx-3 mt-3 shrink-0 border-t border-hairline" />}
        <div className="flex min-h-24 flex-1 flex-col overflow-y-auto overscroll-contain pb-4 contain-size">
          {groups.map((g) => (
            <NavSection key={g.name} group={g} open={open.has(g.name)} holdsCurrent={g.name === here} onToggle={() => toggle(g.name)} current={current} />
          ))}
        </div>
      </nav>
      <TabBar items={items} adds={adds} label={label} current={current} />
    </>
  );
}

// The tapped place is marked at the tap and the current one unmarked (LinkPending), colour only, as in the tab bar.
function NavLink({ item, on }: { item: NavItem; on: boolean }) {
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      aria-current={on ? "page" : undefined}
      className={`flex min-h-9 items-center gap-3 whitespace-nowrap rounded-control px-3 text-meta font-medium transition-colors ${on ? "bg-card text-text ring-1 ring-inset ring-hairline group-has-data-pending/nav:not-has-data-pending:bg-transparent group-has-data-pending/nav:not-has-data-pending:text-text-2 group-has-data-pending/nav:not-has-data-pending:ring-0 group-has-data-pending/nav:not-has-data-pending:[&>svg]:text-current" : "text-text-2 hover:bg-card hover:text-text has-data-pending:bg-card has-data-pending:text-text has-data-pending:ring-1 has-data-pending:ring-inset has-data-pending:ring-hairline has-data-pending:[&>svg]:text-accent-text"} ${press}`}
    >
      <LinkPending />
      <Icon className={`size-4.5 shrink-0 ${on ? "text-accent-text" : ""}`} />
      {item.label}
    </Link>
  );
}

// A heading that opens and shuts its group. Shut, its links are invisible (out of the tab order and hidden from screen readers; visibility
// flips at the end of the closing ease, so they show while it plays), and a dot on the heading says the page you are on is inside. The height
// eases open, and does not move for someone who asked for less motion.
function NavSection({ group, open, holdsCurrent, onToggle, current }: { group: NavGroup; open: boolean; holdsCurrent: boolean; onToggle: () => void; current: (it: NavItem) => boolean }) {
  const id = useId();
  return (
    // A heading sits further from the group above than from its own links, so each group reads as one block.
    <div className="flex flex-col pt-4">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle} className={`flex min-h-8 items-center gap-2 rounded-control px-3 text-meta font-medium text-text-2 transition-colors hover:text-text ${press}`}>
        {group.name}
        {holdsCurrent && !open && <span aria-hidden className="size-1.5 rounded-full bg-accent" />}
        <ChevronDownIcon aria-hidden className={`ml-auto size-4 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={id} className={`grid transition-[grid-template-rows,visibility] duration-200 ease-out motion-reduce:transition-none ${open ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]"}`}>
        <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
          {group.items.map((it) => (
            <NavLink key={it.href} item={it} on={current(it)} />
          ))}
        </div>
      </div>
    </div>
  );
}

// Under 1024px: the four main places as tabs, the quick adds behind a raised + in the middle (none the person may do, no +), and More. More is
// marked when the page you are on is one of its own. As iOS's own tab bar: the bar's background runs to every edge, and the tabs sit inside
// the safe area (above the home indicator, clear of the notch on a phone on its side).
function TabBar({ items, adds, label, current }: { items: NavItem[]; adds: NavItem[]; label: string; current: (it: NavItem) => boolean }) {
  const tabs = items.filter((i) => TABS.includes(i.href));
  // Each item under its sidebar group, so More shows the same headings. An everyday place that is not a tab (Marketing) gets one too.
  const more = items.map((it) => ({ ...it, section: it.group ?? "Daily work" })).filter((i) => !TABS.includes(i.href));
  const inMore = more.some(current);
  const { siteUrl } = useDealerFacts();
  const tab = (on: boolean) => `flex min-h-14 min-w-0 flex-col px-0.5 items-center justify-center gap-0.5 text-[0.75rem] font-medium leading-tight ${on ? "text-accent-text group-has-data-pending/nav:not-has-data-pending:text-text-2" : "text-text-2 has-data-pending:text-accent-text"} ${press}`;
  const tabLink = (it: NavItem) => {
    const Icon = ICONS[it.icon];
    const on = current(it);
    return (
      <li key={it.href} className="min-w-0">
        <Link href={it.href} aria-current={on ? "page" : undefined} className={tab(on)}>
          <LinkPending />
          <Icon className="size-6 shrink-0" />
          <span className="max-w-full truncate">{it.label}</span>
        </Link>
      </li>
    );
  };
  return (
    <Sheet
      title="More"
      closeLabel="Close"
      trigger={(open) => (
        <nav aria-label={label} className="group/nav fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/90 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur-xl reduce-transparency:bg-surface reduce-transparency:backdrop-blur-none lg:hidden">
          {/* Equal columns. From 20rem (320px with the usual text) a column is never narrower than its label, so Test drives and Overview
              are whole beside the +; with large text on a narrow screen there is no room for that, and labels are cut as before. */}
          <ul className="mx-auto grid max-w-xl auto-cols-fr grid-flow-col min-[20rem]:auto-cols-[minmax(min-content,1fr)]">
            {tabs.slice(0, 2).map(tabLink)}
            {adds.length > 0 && <AddButton adds={adds} />}
            {tabs.slice(2).map(tabLink)}
            <li className="min-w-0">
              <button type="button" aria-haspopup="dialog" aria-current={inMore ? "page" : undefined} onClick={open} className={`w-full ${tab(inMore)}`}>
                <MenuIcon className="shrink-0 size-6" />
                <span className="max-w-full truncate">More</span>
              </button>
            </li>
          </ul>
        </nav>
      )}
    >
      <nav aria-label="More" className="flex flex-col overflow-y-auto px-4 pb-6">
        {more.map((it, i) => {
          const Icon = ICONS[it.icon];
          const on = current(it);
          return (
            <div key={it.href} className="contents">
              {it.section && it.section !== more[i - 1]?.section && <p className={`pb-1 text-meta text-text-2 ${i ? "pt-4" : ""}`}>{it.section}</p>}
              <Link href={it.href} aria-current={on ? "page" : undefined} onClick={leaveSheet} className={`flex min-h-12 items-center gap-3 text-body font-medium ${on ? "text-accent-text" : ""}`}>
                <Icon className="size-5 shrink-0 text-text-2" />
                {it.label}
              </Link>
            </div>
          );
        })}
        {siteUrl && (
          <a href={siteUrl} {...NEW_TAB} onClick={leaveSheet} className="mt-4 flex min-h-12 items-center border-t border-hairline text-body text-text-2 underline">
            View your website<span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </nav>
    </Sheet>
  );
}

// The tab bar's +: a round accent button raised over the bar's top edge, which opens the quick adds in a sheet. The whole column is the target.
function AddButton({ adds }: { adds: NavItem[] }) {
  return (
    <li className="min-w-0">
      <Sheet
        title="Add"
        closeLabel="Close"
        trigger={(open) => (
          <button type="button" aria-label="Add" aria-haspopup="dialog" onClick={open} className={`flex min-h-14 w-full items-center justify-center ${press}`}>
            <span className="-mt-5 flex aspect-square w-13 max-w-full items-center justify-center rounded-full bg-accent text-on-accent shadow-lg ring-4 ring-surface">
              <PlusIcon className="size-7" />
            </span>
          </button>
        )}
      >
        <ul className="flex flex-col overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {adds.map((it) => {
            const Icon = ICONS[it.icon];
            return (
              <li key={it.href}>
                <Link href={it.href} onClick={leaveSheet} className="flex min-h-12 items-center gap-3 text-body font-medium">
                  <Icon className="size-5 shrink-0 text-text-2" />
                  {it.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </li>
  );
}

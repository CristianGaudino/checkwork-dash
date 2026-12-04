"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { use, useCallback, useEffect, useId, useRef, useState } from "react";
import { loadNotices, readNotices } from "@/app/notifications/actions";
import { fmtAgo } from "@/lib/admin/format";
import { BellIcon, CalendarIcon, CarIcon, CloseIcon, HelpIcon, InboxIcon, ReceiptIcon, SyncIcon, UsersIcon, WhatsAppIcon, WrenchIcon } from "@/components/stock/icons";
import { press } from "@/components/ui";
import { rowButton } from "./kit";
import { placeSheet, sheetPanel } from "./sheet";

type Data = Awaited<ReturnType<typeof loadNotices>>;
const ICON = { lead: InboxIcon, drive: CalendarIcon, warranty: WrenchIcon, "taken-down": CarIcon, sync: SyncIcon, assigned: UsersIcon, usage: ReceiptIcon, whatsapp: WhatsAppIcon, help: HelpIcon } as const;
const POLL_MS = 60_000;

// The bell: what has come in, in the app only. Loaded when the page changes and once a minute, so a new request shows without a reload.
// A native popover, placed under the bell like the row menus (RowMenu.tsx) on a desktop and a sheet from the foot of the screen over a
// dimmed page on a phone, like the table filters: the browser closes it on Escape or a press outside. New ones come first, tinted, and
// Earlier below them. Each shows what happened as its heading, with when beside it, and what it is about under it.
// `first`: what the page was drawn with (the layout loads it with the page), so the badge is there from the first paint, not only once the
// page is ready and has asked. Null if that load failed: the next one fills it in.
export function NotificationBell({ first }: { first: Promise<Data | null> }) {
  const [data, setData] = useState<Data | null>(use(first));
  const path = usePathname();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Each read counts up, and a load that began before the latest read is dropped: an answer still on its way when "Mark all as read" is
  // pressed would otherwise put the old unread ones back. Once the read is saved, the list is loaded again.
  const reads = useRef(0);
  const load = useCallback(() => {
    const at = reads.current;
    loadNotices().then((d) => at === reads.current && setData(d), () => {}); // a missed poll is tried again on the next one
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load, path]);

  const place = () => placeSheet(panel.current, button.current, load);
  useEffect(place, [load]); // once, as the page becomes ready: places one opened before then (sheet.ts)
  // Read as soon as it is opened from the list; the link then goes on to it.
  const read = (ids?: string[]) => {
    setData((d) => d && { unread: ids ? d.unread - d.items.filter((n) => n.unread && ids.includes(n.id)).length : 0, items: d.items.map((n) => (!ids || ids.includes(n.id) ? { ...n, unread: false } : n)) });
    reads.current++;
    readNotices(ids).then(load, () => {});
  };
  const unread = data?.unread ?? 0;
  const groups = [
    ["New", data?.items.filter((n) => n.unread) ?? []],
    ["Earlier", data?.items.filter((n) => !n.unread) ?? []],
  ] as const;

  return (
    <>
      <button ref={button} type="button" popoverTarget={id} onClick={place} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={`relative inline-flex size-11 shrink-0 items-center justify-center rounded-control text-text-2 transition-colors hover:bg-card hover:text-text ${press}`}>
        <BellIcon className="shrink-0 size-5" />
        {unread > 0 && <span aria-hidden className="absolute right-1.5 top-1.5 inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-accent px-1 text-[0.6875rem] font-semibold leading-none text-on-accent tabular-nums">{unread > 99 ? "99+" : unread}</span>}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        aria-label="Notifications"
        className={`${sheetPanel} sm:w-[24rem]`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
          <h2 className="text-body font-semibold">Notifications</h2>
          <span className="flex items-center gap-1">
            {unread > 0 && (
              <button type="button" onClick={() => read()} className={rowButton}>
                Mark all as read
              </button>
            )}
            <button type="button" aria-label="Close the notifications" onClick={() => panel.current?.hidePopover()} className={`inline-flex size-11 items-center justify-center rounded-control text-text-2 hover:text-text ${press}`}>
              <CloseIcon className="shrink-0 size-4" />
            </button>
          </span>
        </div>
        {data && data.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-body text-text-2">Nothing yet</p>
        ) : (
          <div className="flex max-h-[min(32rem,75dvh)] flex-col overflow-y-auto overscroll-contain pb-2">
            {groups.map(([title, items]) =>
              items.length === 0 ? null : (
                <section key={title} aria-label={title}>
                  <h3 className="sticky top-0 z-10 bg-card px-4 pb-1 pt-3 text-meta font-semibold text-text-2">{title}</h3>
                  <ul className="flex flex-col">
                    {items.map((n) => {
                      const Icon = ICON[n.kind] ?? ICON.lead; // a kind no longer known ("order", before #168) reads as a lead
                      return (
                        <li key={n.id}>
                          <Link
                            href={n.href}
                            onClick={() => {
                              if (n.unread) read([n.id]);
                              panel.current?.hidePopover();
                            }}
                            className={`relative flex items-start gap-3 px-4 py-3 transition-colors ${n.unread ? "bg-info-soft/60 hover:bg-info-soft" : "text-text-2 hover:bg-surface"}`}
                          >
                            {n.unread && <span aria-hidden className="absolute inset-y-0 left-0 w-1 bg-accent" />}
                            <span className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full ${n.unread ? "bg-card text-accent-text" : "bg-surface text-text-2"}`}>
                              <Icon className="size-4" />
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="flex items-baseline justify-between gap-2">
                                <span className={`text-body ${n.unread ? "font-semibold text-text" : ""}`}>{n.text}</span>
                                <span className="shrink-0 text-meta text-text-2">{fmtAgo(n.at)}</span>
                              </span>
                              {n.detail && <span className={`line-clamp-2 text-meta ${n.unread ? "text-text" : "text-text-2"}`}>{n.detail}</span>}
                            </span>
                            {n.unread && <span className="sr-only">Unread</span>}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ),
            )}
          </div>
        )}
      </div>
    </>
  );
}

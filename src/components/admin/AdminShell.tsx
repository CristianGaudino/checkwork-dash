"use client";

import Link from "next/link";
import { AdminNav } from "@/components/admin/AdminNav";
import { NotificationBell } from "@/components/admin/NotificationBell";
import { ExternalIcon } from "@/components/stock/icons";
import { Logo } from "@/components/Logo";
import { NEW_TAB } from "@/components/ui";
import type { DealerProfile } from "@/lib/tenancy/profile";
import type { NavItem } from "@/lib/admin/nav";
import type { loadNotices } from "@/app/notifications/actions";

// The frame of the dealer area (docs/mobile-navigation.md). From 1024px: the whole width of the screen, a sidebar held in place down the
// left on its own surface, and the page beside it. Under 1024px: the dealership's name and the bell on top, the page, and a tab bar at the
// foot of the screen.
// `title` is the dealer's name; `profile` their logo and website; `adds` the quick adds behind the tab bar's +; `notices` the bell's first load.
export function AdminShell({ title, profile, subtitle, nav, adds, navLabel, openGroups, notices, children }: { title: string; profile: Pick<DealerProfile, "logo" | "siteUrl">; subtitle: string; nav: NavItem[]; adds: NavItem[]; navLabel: string; openGroups: string[]; notices: Promise<Awaited<ReturnType<typeof loadNotices>> | null>; children: React.ReactNode }) {
  return (
    <div className="flex-1 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      {/* Under 1024px the name and the bell are a bar that stays at the top (#300), so the bell is always in reach: 3.5rem, which is
          html's scroll-padding-top. Its frosted fill is a layer behind it (before:), never on the aside itself: a backdrop-filter there
          would make the fixed tab bar inside it fixed to the aside instead of the screen. */}
      <aside className="sticky top-0 z-30 flex min-w-0 flex-col border-b border-hairline px-4 py-1.5 before:absolute before:inset-0 before:-z-10 before:bg-surface/90 before:backdrop-blur-xl reduce-transparency:before:bg-surface reduce-transparency:before:backdrop-blur-none sm:px-6 lg:border-b-0 lg:before:hidden lg:h-[calc(100dvh-var(--demo-bar-h,0px))] lg:self-start lg:overflow-x-hidden lg:overflow-y-auto lg:border-r lg:border-hairline lg:bg-rail lg:px-0 lg:py-0">
        <div className="flex items-center justify-between gap-2 lg:pb-3 lg:pl-6 lg:pr-3 lg:pt-5">
          {/* The dealer's own logo (the public site's, light and dark), in a box that keeps its shape: a wide wordmark or a square crest.
              Its name is the logo's text for screen readers and shows on hover, so a long name is never cut short. */}
          <div title={title} className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <Link href="/" aria-label={`${title}, go to the overview`} className="inline-flex max-w-full relative rounded-control outline-offset-2 focus-visible:outline-2 focus-visible:outline-text before:absolute before:-inset-x-1 before:-inset-y-2 before:content-['']">
              <Logo name={title} logo={profile.logo} className="h-7 w-auto max-w-[min(10.5rem,100%)] object-contain object-left lg:h-8" eager />
            </Link>
            <p className="text-meta text-text-2 max-lg:sr-only">{subtitle}</p>
          </div>
          <NotificationBell first={notices} />
        </div>
        <AdminNav items={nav} adds={adds} label={navLabel} openGroups={openGroups} />
        {profile.siteUrl && (
          <div className="hidden items-center border-t border-hairline lg:mx-3 lg:flex lg:min-h-14 lg:pl-3">
            <a href={profile.siteUrl} {...NEW_TAB} className="flex min-w-0 items-center gap-1.5 py-3 text-meta font-medium text-text-2 transition-colors hover:text-text">
              <span className="truncate">View your website</span>
              <ExternalIcon aria-hidden className="size-4 shrink-0" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        )}
      </aside>
      {/* On a phone the page ends above the tab bar (3.5rem and the home indicator), so its last row is never under it. `page` is a named
          container: the `wide` and `narrow` variants (globals.css) ask it for room in rem, so a page's two columns stack with large text. */}
      <main className="@container/page flex min-w-0 flex-col gap-6 px-4 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 lg:px-10 lg:pb-10 lg:pt-0">{children}</main>
    </div>
  );
}

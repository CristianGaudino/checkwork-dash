import Link from "next/link";
import { Children, isValidElement, useId } from "react";
import { card, press } from "@/components/ui";
import { Tween } from "@/components/Tween";
import { AppliedFilters, Filters, LiveSearch, SortHeader, type FilterGroup } from "./TableTools";
import { PER_PAGE_DEFAULT, perPage } from "@/lib/admin/paging";
import { fmtNum } from "@/lib/admin/format";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/stock/icons";
import { TabRow } from "./TabRow";
import { LinkPending } from "./LinkPending";
export { TableFooter, type FilterGroup } from "./TableTools";

// The admin kit: the few pieces every admin page is made of. Same tokens as the site, denser and calmer.

// The page's own bar: its title and its actions. From 1024px it stays at the top while the page scrolls, so where you are and what you can
// do are always in view; the title is sized as a working tool's, not a headline.
// `back` is the way up from an inner page: one small link above the title, the same on every page, never a button among the actions.
export function PageHeader({ title, text, actions, back }: { title: string; text?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 lg:sticky lg:top-0 lg:z-20 lg:-mx-10 lg:min-h-20 lg:border-b lg:border-hairline lg:bg-surface lg:px-10 lg:py-4">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="-ml-1 mb-1 inline-flex min-h-11 items-center gap-0.5 rounded-control pr-2 text-meta font-medium text-text-2 hover:text-text lg:min-h-8">
            <ChevronLeftIcon aria-hidden="true" className="size-4" />
            {back.label}
          </Link>
        )}
        <h1 className="text-title font-bold [overflow-wrap:anywhere]">{title}</h1>
        {text && <p className="mt-0.5 max-w-measure text-meta text-text-2">{text}</p>}
      </div>
      {/* On a phone two or more actions are a full-width grid of equal buttons, each icon above its label: three to a row at 320px with
          the usual text, and fewer to a row (as many as fit, at least 5.5rem each, which grows with the text) with large text, so they never
          run off the screen. A single action (All leads) keeps its own size. From 640px they sit beside the title as they are. */}
      {actions && <div className="flex flex-wrap gap-2 max-sm:has-[>:nth-child(2)]:grid max-sm:has-[>:nth-child(2)]:w-full max-sm:has-[>:nth-child(2)]:grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] max-sm:has-[>:nth-child(2)]:[&>*]:h-auto max-sm:has-[>:nth-child(2)]:[&>*]:min-h-11 max-sm:has-[>:nth-child(2)]:[&>*]:min-w-0 max-sm:has-[>:nth-child(2)]:[&>*]:flex-col max-sm:has-[>:nth-child(2)]:[&>*]:gap-1 max-sm:has-[>:nth-child(2)]:[&>*]:px-2 max-sm:has-[>:nth-child(2)]:[&>*]:py-2 max-sm:has-[>:nth-child(2)]:[&>*]:text-center max-sm:has-[>:nth-child(2)]:[&>*]:[overflow-wrap:anywhere]">{actions}</div>}
    </header>
  );
}

// A titled panel is a region named by its heading, so a screen reader can jump to it. Three kinds: the work of the page (raised, the
// default); `quiet` for what sits beside it (details, settings of the record), flat on a tint, so the eye goes to the work first; and
// `plain`, no frame at all, for a supporting block of a heading and a few lines (a card would make it look as important as the work).
// `text`: one short line under the title, when the title alone cannot say what the panel is for. `label`: the region's name with no title
// shown, for a panel that is the whole page under a heading that already says it (a Settings section).
export function Panel({ title, label, text, count, action, children, className = "", quiet = false, plain = false }: { title?: string; label?: string; text?: string; count?: number; action?: React.ReactNode; children: React.ReactNode; className?: string; quiet?: boolean; plain?: boolean }) {
  const id = useId();
  const frame = plain ? "" : quiet ? "rounded-card border border-hairline bg-row-alt p-5" : `${card} p-5`;
  return (
    <section aria-labelledby={title ? id : undefined} aria-label={title ? undefined : label} className={`${frame} flex min-w-0 flex-col gap-4 ${className}`}>
      {(title || action) && (
        // The title keeps the width of its own line: when the action leaves no room for it, the action wraps onto a line of its own
        // under the title rather than squeezing it. The helper text takes no width of its own ([contain:inline-size]), so it never
        // pushes the action down.
        // On a phone the action's -my-2.5 would eat 10px of the gap below a wrapped action: pb-2.5 gives it back.
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-5 max-sm:has-[>:nth-child(2)]:pb-2.5">
          {title && (
            <div className="flex min-w-0 grow flex-col gap-0.5 [&>p]:[contain:inline-size]">
              <h2 id={id} className="text-section font-semibold">
                {title}
                {count !== undefined && <span className="ml-2 font-normal text-text-2 tabular-nums">{count}</span>}
              </h2>
              {text && <p className="text-meta text-text-2">{text}</p>}
            </div>
          )}
          {/* A 44px box centred on the title line: tap targets reach past it, shorter actions sit on it, the header stays one line tall.
              Its words may wrap (*:whitespace-normal): only when the action alone is wider than the panel, with large text. */}
          {action && <div className="-my-2.5 flex min-h-11 min-w-0 max-w-full items-center *:whitespace-normal">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

// A page in two columns from 1280px (`wider`, so large text gets one): the work on the left, wider, and `aside` (what supports it) on the right. Under 1280px one column,
// the aside after the work.
export function Columns({ children, aside }: { children: React.ReactNode; aside: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 wider:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
      <div className="flex min-w-0 flex-col gap-6">{aside}</div>
    </div>
  );
}

// The link in a panel's corner to the whole list behind it ("All leads"): one look for it everywhere.
export function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 shrink-0 items-center gap-0.5 text-meta font-medium text-accent-text hover:underline">
      {children}
      <ChevronRightIcon aria-hidden="true" className="size-4" />
    </Link>
  );
}

// A figure in a summary (#213): one row of a stacked list, label left and value right, the hint under the label, a hairline between rows.
// `lead`: the page's headline figure instead, set large on its own beside (or, on a phone, above) the rows. One per StatGrid.
// With `href` the whole row (or the headline) is a link to the page behind the number, with a chevron. `tone` colours the hint only
// when it says something good or to act on. `title`: the exact figure behind a rounded one (fmtCompactEur).
// A figure's size from its width (the headline only): a word of six or more letters ("WhatsApp") takes a smaller share of the width.
const LEAD_SIZES = ["text-[min(3.5rem,12cqi)]", "text-[min(3.5rem,15cqi)]", "text-[min(3.5rem,20cqi)]"];
export const figureSize = (value: string) => LEAD_SIZES[/\p{L}{9}/u.test(value) ? 0 : value.length > 8 || /\p{L}{6}/u.test(value) ? 1 : 2];
const HINT_TONE = { good: "text-ok", bad: "text-bad", warn: "text-warn" } as const;
export function StatCard({ label, value, title, hint, tone, href, lead = false, className = "" }: { label: string; value: string; title?: string; hint?: React.ReactNode; tone?: "good" | "bad" | "warn"; href?: string; lead?: boolean; className?: string }) {
  const hintClass = `text-meta ${tone ? HINT_TONE[tone] : "text-text-2"}`;
  if (lead) {
    const body = (
      <>
        <p className="text-body text-text-2">{label}</p>
        <div className="@container min-w-0">
          <p title={title} className={`font-display font-semibold leading-[1.05] tracking-[-0.03em] tabular-nums [overflow-wrap:anywhere] ${figureSize(value)}`}>
            <Tween value={value} />
          </p>
        </div>
        {hint && <p className={hintClass}>{hint}</p>}
      </>
    );
    const frame = `flex min-w-0 flex-col gap-1 ${className}`;
    return href ? (
      <Link href={href} data-lead className={`${frame} -m-2 rounded-control p-2 transition-colors hover:bg-surface`}>
        {body}
      </Link>
    ) : (
      <div data-lead className={frame}>
        {body}
      </div>
    );
  }
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body">{label}</span>
        {hint && <span className={hintClass}>{hint}</span>}
      </span>
      {/* Right-aligned and level with the label; a long one ("Not costed", a make) wraps rather than spill with large text. */}
      <span title={title} className="max-w-[60%] text-right text-heading font-semibold tabular-nums [overflow-wrap:anywhere]">
        <Tween value={value} />
      </span>
    </>
  );
  const frame = `flex min-h-14 min-w-0 items-center gap-3 py-2.5 ${className}`;
  return href ? (
    <Link href={href} data-figure className={`${frame} transition-colors hover:bg-surface`}>
      {body}
      <ChevronRightIcon aria-hidden="true" className="-mr-1 size-4 shrink-0 text-text-2" />
    </Link>
  ) : (
    <div data-figure className={frame}>
      {body}
    </div>
  );
}

// A thin bar filled to a share of its width: ratings, visitors by source. Decorative: the number is always written beside it.
// Neutral by default; `lead` fills the one that matters (the top of a list) in the accent, so the accent stays the one thing that stands out.
export function Meter({ value, max, lead = false }: { value: number; max: number; lead?: boolean }) {
  const share = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-hairline">
      <span className={`block h-full rounded-full ${lead ? "bg-accent" : "bg-chart-muted"}`} style={{ width: `${share}%` }} />
    </span>
  );
}

// A group of figures as one panel (#213): the headline (the StatCard with `lead`) large, and the rest as a stacked list beside it once the
// panel is 42rem wide (a container query, so it holds in a column and with large text), under it before that. Without a headline the
// rows run in two columns from that width. `title` names the group, inside the panel.
export function StatGrid({ children, title }: { children: React.ReactNode; title?: string }) {
  const id = useId();
  const all = Children.toArray(children);
  const hero = all.find((c) => isValidElement(c) && (c.props as { lead?: boolean }).lead);
  const rest = all.filter((c) => c !== hero);
  return (
    <section aria-labelledby={title ? id : undefined} className={`${card} @container min-w-0 px-5 py-4`}>
      {title && (
        <h2 id={id} className="mb-2 text-section font-semibold">
          {title}
        </h2>
      )}
      <div className={hero ? "grid gap-x-10 gap-y-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] @2xl:items-center" : ""}>
        {hero && <div className="min-w-0 py-1">{hero}</div>}
        {rest.length > 0 && (
          <div className={`grid min-w-0 grid-cols-1 gap-x-10 *:border-t *:border-hairline ${hero ? "@2xl:[&>:first-child]:border-t-0" : "[&>:first-child]:border-t-0 @2xl:grid-cols-2 @2xl:[&>:nth-child(2)]:border-t-0"}`}>{rest}</div>
        )}
      </div>
    </section>
  );
}

const TONES = { neutral: "bg-hairline text-text", good: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", info: "bg-info-soft text-info" } as const;
// Urgency, filled: for what needs doing now (overdue, past its date), and only that, so a filled badge always means act.
const STRONG = { warn: "bg-warn text-ink", bad: "bg-bad text-ink" } as const;
export type Tone = keyof typeof TONES;
// A short status in words, never a colour alone. On one line (shrink-0, and nowrap in a table), unless it is wider than the space it is in
// (large text): then it wraps rather than run off the screen.
export function Badge({ tone = "neutral", strong = false, children }: { tone?: Tone; strong?: boolean; children: React.ReactNode }) {
  const look = strong && (tone === "warn" || tone === "bad") ? STRONG[tone] : TONES[tone];
  return <span className={`inline-flex min-h-6 max-w-full shrink-0 items-center rounded-full px-2.5 text-meta font-medium [td_&]:whitespace-nowrap ${look}`}>{children}</span>;
}

// Nothing to show: what that means and, with `action`, the button for the next step. `icon` sits above the title in a soft circle.
// `compact`: inside a panel beside others (the overview's lists), where a tall empty block would leave a hole.
export function EmptyState({ title, text, action, icon, compact = false }: { title: string; text?: string; action?: React.ReactNode; icon?: React.ReactNode; compact?: boolean }) {
  return (
    <div className={`flex flex-col items-center gap-2 px-4 text-center ${compact ? "py-6" : "py-12"}`}>
      {icon && <span aria-hidden="true" className="mb-1 grid size-12 place-items-center rounded-full bg-row-alt text-text-2 [&>svg]:size-6">{icon}</span>}
      <p className={`${compact ? "text-body" : "text-heading"} font-semibold`}>{title}</p>
      {text && <p className="max-w-[45ch] text-body text-text-2">{text}</p>}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

// `hide` keeps a less important column off narrow screens: it shows from that width up. `nowrap` keeps short values (a name, a date) on one line.
// A right-aligned column is figures, which never wrap either.
// `picking`: from 640px, and on a phone while the page says so (<html data-picking>, the stock list's Select).
const HIDE = { sm: "hidden sm:table-cell", md: "hidden md:table-cell", lg: "hidden lg:table-cell", xl: "hidden xl:table-cell", "2xl": "hidden 2xl:table-cell", picking: "hidden sm:table-cell [[data-picking]_&]:table-cell" } as const;
// `sort`: the value the column sorts by; with it, its header sorts the list (sortRows does it on the server, before the list is paged).
// `quietHeader`: the header is for screen readers only (a column of tick boxes).
export type Column<T> = { key: string; header: string; quietHeader?: boolean; cell: (row: T) => React.ReactNode; align?: "right"; className?: string; hide?: keyof typeof HIDE; nowrap?: boolean; sort?: (row: T) => string | number | undefined };

// The list's sort from the URL (?sort=column&dir=asc|desc): a column that sorts, else the page's own order. Empty values go last either way.
export type Sort = { key: string; dir: "asc" | "desc" };
export function sortRows<T>(rows: T[], columns: Column<T>[], sp: { sort?: string; dir?: string }, fallback: Sort): { rows: T[]; sort: Sort } {
  const asked = columns.find((c) => c.key === sp.sort && c.sort);
  const sort: Sort = asked ? { key: asked.key, dir: sp.dir === "desc" ? "desc" : "asc" } : fallback;
  const by = (asked ?? columns.find((c) => c.key === fallback.key))?.sort;
  if (!by) return { rows, sort };
  const sign = sort.dir === "asc" ? 1 : -1;
  const empty = (v: unknown) => v === undefined || v === "";
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [by(a), by(b)];
    if (empty(x) || empty(y)) return empty(x) === empty(y) ? 0 : empty(x) ? 1 : -1;
    return sign * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "en-IE", { numeric: true, sensitivity: "base" }));
  });
  return { rows: sorted, sort };
}
// A table that leaves columns out on a smaller screen says so there (#300), up to the widest screen that still leaves one out. Only up to
// a laptop (lg): a column kept for a very wide screen (Mileage on Stock) is not missed at 1280px. Nor the tick boxes (`picking`), which
// a phone has behind Select.
const MORE_NOTE = { sm: "sm:hidden", md: "md:hidden", lg: "lg:hidden" } as const;
export const moreNote = (columns: { hide?: keyof typeof HIDE }[]): string | undefined => (["lg", "md", "sm"] as const).filter((b) => columns.some((c) => c.hide === b)).map((b) => MORE_NOTE[b])[0];
const colClass = (c: Column<unknown>) => `${c.hide ? HIDE[c.hide] : ""} ${c.nowrap || c.align === "right" ? "whitespace-nowrap" : ""}`;

// The dealer's tables: every other row filled, so a long list is easy to follow across; 48px rows; numbers on the right in even figures.
// A table wider than its card scrolls sideways inside it at every width, so no column or button is ever cut off.
// `bare` drops the table's own card, for use inside a Panel. `linkRows`: each row is one link, the one with `after:absolute after:inset-0`
// in its first cell, so the whole row is clickable.
// `sort`: the list's sort now, so the sortable headers show it. Rows are 48px.
export function DataTable<T>({ columns, rows, rowKey, empty, bare = false, linkRows = false, label, sort }: { columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; empty?: React.ReactNode; bare?: boolean; linkRows?: boolean; label?: string; sort?: Sort }) {
  const frame = bare ? "" : card;
  if (rows.length === 0) return <div className={frame}>{empty ?? <EmptyState title="Nothing here yet" />}</div>;
  const note = moreNote(columns);
  return (
    // Focusable, so a keyboard user can scroll it sideways on a phone.
    <div tabIndex={0} aria-label={label} className={`${frame} overflow-x-auto`}>
      {/* 18rem at least, so a column is never squeezed to a word a line, but never wider than its card for that alone: a two-column
          table (stock, leads, margins) fits a 320px phone. A table whose columns need more scrolls inside its card. */}
      <table data-list className="w-full min-w-[min(18rem,100%)] border-collapse text-left text-body">
        <thead>
          <tr className="text-meta text-text-2">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={sort?.key === c.key && c.sort ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                className={`relative z-10 h-11 border-b border-hairline bg-card px-4 font-medium ${c.align === "right" ? "text-right" : ""} ${colClass(c as Column<unknown>)}`}
              >
                {/* The screen reader text is positioned inside this cell (relative above), so the scroll box clips it and it cannot widen the page. */}
                {c.quietHeader ? <span className="sr-only">{c.header}</span> : c.sort && sort ? <SortHeader k={c.key} label={c.header} active={sort.key === c.key} dir={sort.dir} align={c.align} /> : c.header || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className={`even:bg-row-alt ${linkRows ? "relative transition-colors hover:bg-surface" : ""}`}>
              {columns.map((c) => (
                <td key={c.key} className={`h-12 px-4 py-2 align-middle ${c.align === "right" ? "text-right tabular-nums" : ""} ${c.className ?? ""} ${colClass(c as Column<unknown>)}`}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className={`border-t border-hairline px-4 py-2 text-meta text-text-2 ${note}`}>More on a bigger screen</p>}
    </div>
  );
}

// The summary that is also the filter: one segment per view with its count, the chosen one filled. The filter lives in the URL, so a
// filtered list can be shared and the back button works. Never a row of numbers above a separate row of chips. On a phone the bar scrolls
// sideways (TabRow): the chosen one is scrolled into view and an edge with more past it fades. From 640px the segments share the width
// equally and shrink to their words before the bar scrolls, so on a laptop (a mouse does not scroll a row sideways) every one is in view.
// `lead`: the view acted on first (#213): its count in the accent, never a bigger segment, so the bar reads as one control.
export type SummaryTab = { label: string; href: string; active: boolean; count?: number | string; hint?: string; lead?: boolean };
export function SummaryTabs({ items, label = "Filter" }: { items: SummaryTab[]; label?: string }) {
  // One bar of equal segments with hairlines between them (#213): a filter, not a row of figure cards. The chosen one takes the tonal
  // fill; the one acted on first (`lead`) shows its count in the accent. On a phone the bar scrolls sideways inside its frame.
  return (
    <div className="min-w-0 rounded-card border border-hairline/70 bg-card shadow-panel">
      <TabRow current={items.find((i) => i.active)?.href ?? ""} aria-label={label} className="group/tabs scrollbar-none flex gap-1 overflow-x-auto rounded-card p-1">
        {items.map((i) => (
          <Link
            key={i.label}
            href={i.href}
            aria-current={i.active ? "true" : undefined}
            data-lead={i.lead || undefined}
            className={`group/tab relative flex min-w-24 shrink-0 grow flex-col sm:min-w-fit sm:shrink sm:basis-0 gap-0.5 rounded-control px-4 py-2.5 transition-colors not-first:before:absolute not-first:before:inset-y-3 not-first:before:-left-0.5 not-first:before:w-px not-first:before:bg-hairline aria-[current]:before:hidden [[aria-current]+&]:before:hidden ${i.active ? "bg-accent-soft group-has-data-pending/tabs:not-has-data-pending:bg-transparent" : "hover:bg-surface has-data-pending:bg-accent-soft"} ${press}`}
          >
            <LinkPending />
            <span className={`text-meta text-nowrap ${i.active ? "text-accent-text" : "text-text-2"}`}>{i.label}</span>
            {i.count !== undefined && (
              <span className={`text-heading font-semibold tabular-nums ${i.active || i.lead ? "text-accent-text" : ""}`}>
                {typeof i.count === "number" ? <Tween value={fmtNum(i.count)} /> : i.count}
              </span>
            )}
            {/* A hint may wrap from 640px, so a full bar shrinks to its labels before it scrolls. */}
            {i.hint && <span className="text-meta text-nowrap text-text-2 sm:text-wrap">{i.hint}</span>}
          </Link>
        ))}
      </TabRow>
    </div>
  );
}

// Above a table: its search and one Filters button (every filter it has, in a panel), and under them the filters that are on, as chips to
// take off. On a phone the search and Filters share a row; with large text the buttons wrap under the search.
// `action`: one more control in the row, after the filters (the stock list's Select on a phone).
export function TableToolbar({ search, filters, action }: { search?: { placeholder: string; label: string }; filters?: FilterGroup[]; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {search && <LiveSearch placeholder={search.placeholder} label={search.label} />}
        {filters && filters.length > 0 && <Filters groups={filters} />}
        {action}
      </div>
      {filters && <AppliedFilters groups={filters} />}
    </div>
  );
}

// Long lists in pages, so a dealer with a big stock or a busy year of leads gets a page that loads fast and reads well. `page` is
// 1-based and clamped, so a stale link past the end shows the last page, never an empty one. `per` is the footer's Rows (?per=).
export function paginate<T>(rows: T[], asked: string | undefined, size = PER_PAGE_DEFAULT) {
  const pageCount = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pageCount, Math.max(1, Number.parseInt(asked ?? "1", 10) || 1));
  return { rows: rows.slice((page - 1) * size, page * size), page, pageCount, total: rows.length, per: size };
}
// A table's page from the URL (?page=, ?per=), ready for its footer: <TableFooter {...pageOf(rows, sp)} />.
export const pageOf = <T,>(rows: T[], sp: { page?: string; per?: string }) => paginate(rows, sp.page, perPage(sp.per));

// Buttons in a row or a list: always a word, sometimes an icon before it. The levels are in docs/dashboard-polish.md (Buttons).
const rowBase = `inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-3 text-meta font-medium transition-colors ${press}`;
// Tertiary: text only, for the rest of a row's actions, See all, More.
export const rowButton = `${rowBase} text-accent-text hover:bg-accent-soft`;
// The row's most used action (Call, Confirm, Add sale details): tonal, one per row.
export const rowButtonStrong = `${rowBase} bg-accent-soft text-accent-text hover:bg-accent-soft-hover`;
// Delete or remove in a row: red text, a red tint on hover.
export const rowDanger = `${rowBase} text-bad hover:bg-bad-soft`;
// A link in running text (a name in a line of activity): it looks the same, but its hit area is at least 44px each way, centred on it,
// so it is easy to tap on a phone without making the line taller. An inline block, so a name that wraps is still one box to measure from.
export const tapArea = "relative inline-block after:absolute after:left-1/2 after:top-1/2 after:h-[max(100%,2.75rem)] after:w-[max(100%_+_8px,2.75rem)] after:-translate-x-1/2 after:-translate-y-1/2";

// A page's views, one at a time (Today, Week, List): links, so the view is in the URL. Not a filter: a view changes how the page is laid out.
// Too many for a small phone (Reports' four at 320px), it scrolls sideways as a tab row does, with the fade.
// `count`: how many the view holds, after its words and quieter (Leads' To answer and All).
export function Segmented({ items, label }: { items: { label: string; href: string; active: boolean; count?: number }[]; label: string }) {
  return (
    // As SummaryTabs: the tapped view is chosen at the tap (LinkPending).
    <TabRow current={items.find((i) => i.active)?.href ?? ""} aria-label={label} className="group/tabs scrollbar-none inline-flex max-w-full sm:self-start overflow-x-auto rounded-control bg-hairline p-1 dark:bg-surface dark:ring-1 dark:ring-inset dark:ring-hairline">
      {items.map((i) => (
        <Link key={i.label} href={i.href} aria-current={i.active ? "page" : undefined} className={`inline-flex min-h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-[calc(var(--radius-control)-4px)] px-4 text-meta max-sm:flex-1 max-sm:px-3 font-medium ${i.active ? "bg-card text-text shadow-[0_1px_3px_rgb(22_26_51/0.18)] dark:bg-hairline group-has-data-pending/tabs:not-has-data-pending:bg-transparent group-has-data-pending/tabs:not-has-data-pending:text-text-2 group-has-data-pending/tabs:not-has-data-pending:shadow-none" : "text-text-2 hover:text-text has-data-pending:bg-card has-data-pending:text-text has-data-pending:shadow-[0_1px_3px_rgb(22_26_51/0.18)] dark:has-data-pending:bg-hairline"} ${press}`}>
          <LinkPending />
          {i.label}
          {i.count !== undefined && <span className="ml-1.5 tabular-nums text-text-2">{fmtNum(i.count)}</span>}
        </Link>
      ))}
    </TabRow>
  );
}

// Everyone | For me (#126): a small pill sized to sit beside a title, the chosen half a raised thumb that slides across. Links, as it
// changes ?mine= in the URL. 36px tall, each half's hit area 44px. In dark the track is the deeper surface and the thumb the lighter
// hairline, so it still reads as raised.
export function WhoseSwitch({ label, everyone, forMe, mine }: { label: string; everyone: string; forMe: string; mine: boolean }) {
  const half = (text: string, href: string, on: boolean) => (
    <Link href={href} aria-current={on ? "page" : undefined} className={`relative z-10 inline-flex h-8 min-w-0 items-center justify-center whitespace-nowrap rounded-full px-[max(4px,calc(28px-0.875rem))] text-meta font-medium transition-colors after:absolute after:inset-x-0 after:-inset-y-1.5 motion-reduce:transition-none ${on ? "text-text group-has-data-pending/whose:not-has-data-pending:text-text-2" : "text-text-2 hover:text-text has-data-pending:text-text"}`}>
      <LinkPending />
      <span className="truncate">{text}</span>
    </Link>
  );
  // With large text the padding gives way first (14px at normal size, less as the text grows), so the words still fit a phone. Still too
  // wide for its line (320px at 150%), it shrinks with its panel rather than run off the screen, and the words end in "…".
  // The thumb starts its slide at the tap, toward the half whose link is on its way (LinkPending), so the slide is the answer to the tap.
  return (
    <nav aria-label={label} className="group/whose relative inline-grid max-w-full shrink-0 grid-cols-2 rounded-full bg-hairline p-0.5 dark:bg-surface dark:ring-1 dark:ring-inset dark:ring-hairline">
      <span aria-hidden="true" className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-card shadow-[0_1px_3px_rgb(22_26_51/0.18)] transition-transform duration-200 ease-out motion-reduce:transition-none dark:bg-hairline ${mine ? "translate-x-full group-has-[a:first-of-type_[data-pending]]/whose:translate-x-0" : "group-has-[a:last-of-type_[data-pending]]/whose:translate-x-full"}`} />
      {half("Everyone", everyone, !mine)}
      {half("For me", forMe, mine)}
    </nav>
  );
}

// A one-line result at the top of a page (saved, deleted, not connected). Only fixed text the page knows, never text from the URL.
const NOTICE_TONES = { good: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", neutral: "bg-hairline text-text" } as const;
export function Notice({ tone = "good", children }: { tone?: keyof typeof NOTICE_TONES; children: React.ReactNode }) {
  return (
    <p role="status" className={`rounded-control px-4 py-3 text-body ${NOTICE_TONES[tone]}`}>
      {children}
    </p>
  );
}

// A record's details as rows (#213): label left, value right, a hairline between rows, two columns of rows once the panel is 36rem wide (a
// container query, so a narrow column or large text keeps one). An order, a claim, a booking, a deposit, a profile.
export function Facts({ items, label }: { items: (readonly [string, React.ReactNode, string?])[]; label?: string }) {
  return (
    <div className="@container">
      <dl aria-label={label} className="grid grid-cols-1 gap-x-10 *:border-t *:border-hairline [&>:first-child]:border-t-0 @xl:grid-cols-2 @xl:[&>:nth-child(2)]:border-t-0">
        {items.map(([label, value, className = ""]) => (
          <div key={label} className="flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5">
            <dt className="text-meta text-text-2">{label}</dt>
            <dd className={`min-w-0 text-right text-body [overflow-wrap:anywhere] ${className}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export const adminInput = "h-11 rounded-control border border-control bg-card px-3 text-body";
// Primary: filled, the main thing to do in a panel or screen area, one per area.
export const adminButton = `inline-flex min-h-11 py-2 items-center justify-center gap-2 rounded-control bg-accent px-5 text-meta font-semibold text-on-accent ${press}`;
// Secondary: a tonal fill, no outline, for the other actions beside the primary.
export const adminButtonQuiet = `inline-flex min-h-11 py-2 items-center justify-center gap-2 rounded-control bg-accent-soft px-5 text-meta font-semibold text-accent-text transition-colors hover:bg-accent-soft-hover ${press}`;
// For what cannot be taken back: a red tint, never solid, so it never reads as the main action.
export const dangerButton = `inline-flex min-h-11 py-2 items-center justify-center gap-2 rounded-control bg-bad-soft px-5 text-meta font-semibold text-bad ${press}`;

// The buttons at the foot of a form, a dialog or a panel's own actions: on the right, the main one right-most and Cancel (quiet) before it,
// as macOS, iOS and Material dialogs order them. When they do not fit a phone's width the main one wraps to the right of the line
// below, in thumb reach. A status beside them ("Saved") takes `mr-auto` to sit on the left. Inside a Dialog it stays at the foot.
export function FormActions({ children }: { children: React.ReactNode }) {
  return (
    <div data-actions className="flex flex-wrap items-center justify-end gap-2">
      {children}
    </div>
  );
}

// A labelled form control. `children` is the control itself, so selects, textareas and inputs share one frame.
export function Field({ label, hint, error, children, className = "" }: { label: string; hint?: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="text-meta font-semibold">{label}</span>
      {children}
      {hint && !error && <span className="text-meta text-text-2">{hint}</span>}
      {error && (
        <span role="alert" className="text-meta text-destructive">
          {error}
        </span>
      )}
    </label>
  );
}

// One answer from a few, as radio buttons under a legend: what happened to a deposit, why a sale was undone. Errors as Field shows them.
export function Choice({ name, options, value, onChange, legend, error, className = "" }: { name: string; options: [string, string][]; value: string; onChange: (v: string) => void; legend: string; error?: string; className?: string }) {
  return (
    <fieldset className={`flex flex-col gap-2 ${className}`}>
      <legend className="mb-1 text-meta font-medium">{legend}</legend>
      {options.map(([v, label]) => (
        <label key={v} className="flex min-h-11 items-center gap-3 text-body">
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="size-5 shrink-0 accent-accent" />
          {label}
        </label>
      ))}
      {error && (
        <span role="alert" className="text-meta text-destructive">
          {error}
        </span>
      )}
    </fieldset>
  );
}

// The first and last word's first letters: "Caoimhín Ó Súilleabháin-Mac Giolla Phádraig" is CP.
export const initials = (name: string) => {
  const w = name.split(/\s+/).filter(Boolean);
  return (w.length > 1 ? [w[0]!, w.at(-1)!] : w).map((x) => x[0]!.toUpperCase()).join("");
};

// Initials in a circle: a person at a glance.
export function Avatar({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-hairline text-meta font-medium text-text ${className}`}>
      {initials(name)}
    </span>
  );
}

// One choice among several, as a button that posts on its own: a server action gets the `name` and `value`. The chosen one is filled.
// A choice among a few (a status, who has it), filled when it is the one now. ChoiceAct (ActButton.tsx) runs it with Undo in its toast.
// A neutral chip, not an outline, so a row of choices never reads as a row of buttons of equal weight. In dark the chosen one is the soft
// accent with an accent edge (an off-white fill was the loudest thing on the page); the edge tells it from a chip under the pointer.
export const choicePill = (active: boolean) => `inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-meta font-medium transition-colors ${active ? "bg-text text-ink dark:bg-accent-soft dark:text-accent-text dark:ring-1 dark:ring-inset dark:ring-accent" : "bg-hairline text-text hover:bg-accent-soft hover:text-accent-text"} ${press}`;

// What needs doing, as a list a person works down: each row says what it is, why it matters now (`detail`) and has the button that does
// it (`action`: that one button, and a RowMenu for the rest, #95), so nobody has to work out where to go. The marker on the left is the urgency: `now` (red) is late or due today, `soon`
// (amber) is coming up, `info` is worth knowing. The row's own link (`href`) opens the thing; the action sits above it and is what a press
// on it hits. Inside a Panel, or on its own as the page's first block.
// The marker alone carries the colour; the icon stays neutral, so a long list of late rows is not a wall of red.
const TASK_MARK = { now: "bg-bad", soon: "bg-warn", info: "bg-hairline" } as const;
export type TaskUrgency = keyof typeof TASK_MARK;
export function TaskList({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <ul aria-label={label} className="-mx-1 flex flex-col divide-y divide-hairline">
      {children}
    </ul>
  );
}
// `mark`: a small mark before the title, on every screen (a network's logo), where `icon` is the big one from 640px.
// `className`: which screens the row shows on, when a list shows fewer rows on a phone (the Overview's To do).
export function Task({ title, detail, href, action, icon, mark, urgency = "info", count, className = "" }: { title: string; detail?: React.ReactNode; href?: string; action?: React.ReactNode; icon?: React.ReactNode; mark?: React.ReactNode; urgency?: TaskUrgency; count?: number; className?: string }) {
  return (
    // The buttons sit beside the words at the row's right edge, on a phone too (#300), so a phone shows more to-dos a screen; only when
    // the words would be squeezed under 8rem do they take their own line under them, still on the right, so every row's buttons line up.
    <li className={`relative flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 py-3 pl-4 pr-1 transition-colors has-[>a:hover]:bg-surface ${className}`}>
      <span aria-hidden="true" className={`absolute inset-y-3 left-0 w-1 rounded-full ${TASK_MARK[urgency]}`} />
      {icon && <span aria-hidden="true" className={`hidden size-10 shrink-0 place-items-center sm:grid rounded-control bg-row-alt text-text-2 [&>svg]:size-5`}>{icon}</span>}
      <span className="flex min-w-[min(8rem,100%)] flex-1 flex-col sm:min-w-[min(12rem,100%)]">
        <span className={`font-medium ${mark ? "inline-flex items-center gap-1.5" : ""}`}>
          {mark}
          {count !== undefined && <span className="mr-1.5 tabular-nums">{fmtNum(count)}</span>}
          {title}
        </span>
        {detail && <span className="text-meta text-text-2">{detail}</span>}
      </span>
      {href && <Link href={href} aria-label={count !== undefined ? `${count} ${title}` : title} className="absolute inset-0" />}
      {action && <span className="relative z-10 ml-auto flex max-w-full shrink flex-wrap justify-end gap-2">{action}</span>}
    </li>
  );
}

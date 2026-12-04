import { EmptyState, Meter } from "@/components/admin/kit";
import { BrandIcon, SourceIcon, brandsIn } from "@/components/admin/BrandIcon";
import { fmtCompact } from "@/lib/admin/format";

// Charts drawn by hand in SVG and HTML: no library, nothing to load. Colours come from the tokens, so both themes work. Each chart
// carries its numbers as text for a screen reader, and never relies on colour alone.

type Point = { label: string; value: number };

// A filled line over time. The line keeps a constant width however the box is stretched (non-scaling-stroke).
// `format` writes a value (euros on Results, a plain count on Website), in the caption and the table read aloud. Rounded by default:
// a chart is read at a glance (fmtCompact).
// `empty`: what a period with nothing in it says, in place of a flat line.
export function AreaChart({ data, summary, format = fmtCompact, empty = "No sales in this period" }: { data: Point[]; summary: string; format?: (n: number) => string; empty?: string }) {
  if (!data.some((d) => d.value)) return <EmptyState compact title={empty} />;
  const W = 600;
  const H = 180;
  const max = Math.max(1, ...data.map((d) => d.value));
  const x = (i: number) => (data.length > 1 ? (i / (data.length - 1)) * W : W / 2);
  const y = (v: number) => H - 8 - (v / max) * (H - 40); // room above the highest point for its label
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d.value).toFixed(1)}`).join(" ");
  const area = data.length ? `${line} L${x(data.length - 1).toFixed(1)} ${H} L${x(0).toFixed(1)} ${H} Z` : "";
  const peak = data.reduce((m, d) => (d.value > m.value ? d : m), data[0] ?? { label: "", value: 0 });
  // The highest point carries its value, so the line has a scale to read against. Kept inside the box at either end.
  const at = data.length ? (x(data.indexOf(peak)) / W) * 100 : 50;
  return (
    <figure className="flex flex-col gap-2">
      <div className="relative">
      {data.length > 0 && (
        <>
          <span aria-hidden="true" className="absolute size-2 -translate-1/2 rounded-full bg-accent" style={{ left: `${at}%`, top: `${(y(peak.value) / H) * 100}%` }} />
          <span aria-hidden="true" className={`absolute top-0 whitespace-nowrap text-meta font-semibold tabular-nums ${at < 15 ? "" : at > 85 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: `${at}%` }}>
            {format(peak.value)}
          </span>
        </>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={summary} className="h-44 w-full text-accent-text">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={y(f * max)} y2={y(f * max)} stroke="var(--color-hairline)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={area} fill="currentColor" opacity="0.12" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      </div>
      <figcaption className="flex flex-wrap justify-between gap-x-4 text-meta text-text-2">
        <span>{data[0]?.label}</span>
        <span>{data.at(-1)?.label}</span>
      </figcaption>
      {/* A div clips the hidden table: a table ignores a 1px width, and would stretch the page. */}
      <div className="sr-only">
      <table>
        <caption>{summary}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th scope="row">{d.label}</th>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}

// Horizontal bars with the number beside each. `of` is what a full bar means (the biggest value by default).
// `sources`: the labels are lead sources, each with its mark (SourceIcon), network or not.
export function BarList({ items, of, format = fmtCompact, sources = false }: { items: { label: string; value: number; note?: string }[]; of?: number; format?: (n: number) => string; sources?: boolean }) {
  const full = of ?? Math.max(1, ...items.map((i) => i.value));
  // A list with any network's mark keeps a mark's room on every row, so Website and Phone start where WhatsApp does.
  const marks = sources || items.some((i) => brandsIn(i.label).length > 0);
  return (
    <ul className="flex flex-col gap-3">
      {items.map((i, index) => (
        <li key={i.label} className="flex flex-col gap-1">
          {/* The figure wraps under the label, on the right, only when both cannot share a line (large text). */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 text-body">
            <span className="inline-flex min-w-0 flex-1 basis-[min(6rem,100%)] items-center gap-1.5">{marks ? <span className="inline-flex min-w-4 shrink-0">{sources ? <SourceIcon name={i.label} /> : <BrandIcon name={i.label} />}</span> : null}{i.label}<span className="sr-only">:</span></span>
            <span className="ml-auto max-w-full shrink-0 text-right font-semibold tabular-nums">
              {format(i.value)}
              {/* The comma for a screen reader, so "75, 32 won" is never heard as one number. */}
              {i.note && <span className="ml-2 text-meta font-normal text-text-2"><span className="sr-only">, </span>{i.note}</span>}
            </span>
          </div>
          <Meter value={i.value} max={full} lead={index === 0} />
        </li>
      ))}
    </ul>
  );
}

// How long a car has been for sale, on a scale to half again the dealer's old stock days (`oldDays`): amber from `late`, when it is worth a
// price check. The days are written beside.
export function AgeBar({ days, late, oldDays }: { days: number; late: number; oldDays: number }) {
  return (
    <span aria-hidden className="block h-1.5 w-16 overflow-hidden rounded-full bg-hairline">
      <span className={`block h-full rounded-full ${days >= late ? "bg-warn" : "bg-control"}`} style={{ width: `${Math.min(100, (days / (oldDays * 1.5)) * 100)}%` }} />
    </span>
  );
}

// Where a record is on its way, as dots in a table row: the steps done, the one it is at (larger, in the accent), the rest to come. A list
// of them reads down the column at a glance. A record's own page has its status buttons, which say the same, so it has none.
export function StepDots({ steps, at, className = "" }: { steps: readonly string[]; at: number; className?: string }) {
  return (
    <span role="img" aria-label={`Step ${at + 1} of ${steps.length}: ${steps[at]}`} className={`inline-flex items-center gap-1 ${className}`}>
        {steps.map((s, i) => (
          <span key={s} className={`rounded-full ${i === at ? "size-2.5 bg-accent" : `size-2 ${i < at ? "bg-text-2" : "bg-hairline"}`}`} />
      ))}
    </span>
  );
}

// Time used of a span (a warranty, from the sale to its end): how much is left at a glance, the words saying it exactly.
export function TimeLeft({ from, to, now, text }: { from: number; to: number; now: number; text: string }) {
  const used = to > from ? Math.min(1, Math.max(0, (now - from) / (to - from))) : 1;
  return (
    <span className="flex flex-col gap-1.5">
      <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-hairline">
        <span className={`block h-full rounded-full ${used >= 1 ? "bg-control" : used > 0.85 ? "bg-warn" : "bg-ok"}`} style={{ width: `${used * 100}%` }} />
      </span>
      <span className="text-meta text-text-2">{text}</span>
    </span>
  );
}

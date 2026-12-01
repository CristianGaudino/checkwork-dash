"use client";

import { useRef, useState, useTransition } from "react";
import { SearchIcon } from "@/components/stock/icons";
import { adminButtonQuiet } from "@/components/admin/kit";
import { BUSY } from "@/components/admin/ActButton";
import { regSummary } from "@/lib/reg";
import { DEALER_SWITCHED, switchedDealer } from "@/lib/tenancy/drawn-for";
import type { CarFound, RegLookup as Found } from "@/lib/reg-lookup";

// The "Look up" beside a registration box, on the dashboard's forms (staff only: the website has none, #182). It asks the server
// (src/lib/reg-lookup.ts) and hands what came back to `onFound`; the form decides which boxes to fill (never one the person already typed
// in). The line under it says what the plate shows, or that it is not an Irish registration.
// Without `onFound` (a lead in the dashboard) it only says what it found.
// `lookup`: the dashboard's own action (behind Access).
// Pressing again for the same plate reuses the last answer: a repeat never reaches the server, let alone the paid service.
const plate = (reg: string) => reg.toUpperCase().replace(/[^A-Z0-9]/g, "");
export function RegLookup({ reg, onFound, lookup, className = "" }: { reg: string; onFound?(found: { year: number; car?: CarFound }): void; lookup: (reg: unknown) => Promise<Found | null>; className?: string }) {
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const last = useRef<{ plate: string; r: Found } | null>(null);
  const look = () =>
    start(async () => {
      let switched = false;
      // A lookup refused because another tab switched dealer says so on the line, keeping what is typed in the form.
      const r: Found | null = last.current?.plate === plate(reg) ? last.current.r : await lookup(reg).catch((e) => ((switched = switchedDealer(e)), null));
      if (switched) return setSaid(DEALER_SWITCHED);
      if (r) last.current = { plate: plate(reg), r };
      if (!r) return setSaid("We could not read that as an Irish registration. Fill in the details below.");
      onFound?.({ year: r.year, car: r.car });
      setSaid(r.car ? `${r.car.make} ${r.car.model}. ${regSummary(r)}.` : r.limited ? `${regSummary(r)}. Lookups have reached this month's limit, so fill in the rest below.` : `${regSummary(r)}.`);
    });
  // Two pieces for the parent's row: the button sits beside the box, and the line under the whole row.
  // `className` sets the height to match the box beside it and the offset past its label.
  return (
    <>
      <button type="button" onClick={look} disabled={pending || !reg.trim()} aria-busy={pending || undefined} className={`inline-flex shrink-0 items-center justify-center gap-2 px-5 disabled:opacity-60 ${adminButtonQuiet} ${BUSY} ${className}`}>
        <SearchIcon className="size-5" />
        {pending ? "Looking up" : "Look up"}
      </button>
      <p role="status" aria-live="polite" className="basis-full text-meta text-text-2 empty:hidden">
        {said}
      </p>
    </>
  );
}

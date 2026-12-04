"use client";

import { useState } from "react";
import { adminInput } from "@/components/admin/kit";
import { CarThumb } from "@/components/admin/CarThumb";
import { SearchIcon } from "@/components/stock/icons";
import { press } from "@/components/ui";
import type { CarCard } from "@/lib/admin/car-cards";

// Choosing a car from the stock: compact rows (#300), a small photo, the title, the price and the colour and reg, one across on a phone and
// two from 640px, so a phone shows several cars a screen, with a search on make, model, colour and registration. Colour and registration are on the card, so two of the same model are told apart. The new post and the test drive
// booking both start here. `hint` is a line of its own on a card (why it is worth a post). The first FIRST cards show (the page puts the likely
// ones first); the rest wait behind Show all, so a phone is not one long scroll. A search looks through every car.
const FIRST = 8;
export function CarPicker({ cars, value, onPick }: { cars: CarCard[]; value: string; onPick: (slug: string) => void }) {
  const [find, setFind] = useState("");
  const [all, setAll] = useState(false);
  const q = find.trim().toLowerCase();
  const found = q ? cars.filter((c) => [c.title, c.colour, c.reg].some((t) => t?.toLowerCase().includes(q))) : cars;
  // The chosen car stays in view even when it is past the first few.
  const shown = all || q ? found : [...found.slice(0, FIRST), ...found.slice(FIRST).filter((c) => c.slug === value)];
  return (
    <div className="flex flex-col gap-4">
      <label className="relative block">
        <span className="sr-only">Search cars</span>
        <SearchIcon className="shrink-0 pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-2" />
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search make, model or reg" className={`${adminInput} w-full pl-9`} />
      </label>
      {shown.length === 0 ? (
        <p className="text-body text-text-2">No car for sale matches.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {shown.map((c) => (
            <li key={c.slug}>
              <button
                type="button"
                aria-pressed={c.slug === value}
                onClick={() => onPick(c.slug)}
                className={`flex h-full min-h-16 w-full items-center gap-3 rounded-card border bg-card p-2 pr-3 text-left ${c.slug === value ? "border-accent ring-2 ring-accent" : "border-hairline"} ${press}`}
              >
                <span className="h-12 w-16 shrink-0 overflow-hidden rounded-control bg-photo-bg">
                  <CarThumb src={c.photo} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="line-clamp-2 text-meta font-medium">{c.title}</span>
                  <span className="text-meta text-text-2">
                    <span className="tabular-nums">{c.price}</span>
                    {(c.colour || c.reg) && ` · ${[c.colour, c.reg].filter(Boolean).join(", ")}`}
                  </span>
                  {c.hint && <span className="text-meta font-medium text-accent-text">{c.hint}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {shown.length < found.length && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 self-start text-meta font-medium text-accent-text underline">
          Show all {found.length} cars
        </button>
      )}
    </div>
  );
}

"use client";

import { useEffect, useId, useRef } from "react";
import { MoreIcon } from "@/components/stock/icons";
import { rowButton } from "./kit";
import { popIn } from "@/components/ui";

// A row's other actions (#95: a row shows only its next step and this menu), behind an icon named "More for <name>", so a row keeps one
// button and fits its width. A native popover: it sits above the
// page (a table's scroll box cannot clip it), and the browser closes it on Escape or a press outside, returning focus to the icon. Placed
// under the button, right edges level (above it near the bottom of the screen), and closed on scroll so it never floats from its row.
// `trigger` and `triggerClassName`: something else opens it (a labelled More button, a photo), in place of the three-dot icon.
export function RowMenu({ label, children, trigger, triggerClassName }: { label: string; children: React.ReactNode; trigger?: React.ReactNode; triggerClassName?: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // Runs on the press, before the browser opens it; the next frame, once it has a size, it is put in place.
  const place = () =>
    requestAnimationFrame(() => {
      const m = menu.current;
      const b = button.current?.getBoundingClientRect();
      if (!m || !b) return;
      if (m.matches(":popover-open")) {
        const below = b.bottom + 4 + m.offsetHeight <= window.innerHeight - 8;
        m.style.top = `${below ? b.bottom + 4 : Math.max(8, b.top - 4 - m.offsetHeight)}px`;
        m.style.left = `${Math.max(8, b.right - m.offsetWidth)}px`;
        window.addEventListener("scroll", () => m.matches(":popover-open") && m.hidePopover(), { capture: true, once: true });
      }
      m.dataset.ready = "";
    });
  // A press before the page is ready opens it through the browser alone (popoverTarget), with no `place`: it stays hidden until the page
  // is ready (data-ready), then it is put in place, so that first press is never lost in a corner of the screen.
  useEffect(() => void place(), []);
  return (
    <>
      {/* An icon, square at the row's button height; its hit area stays 44px in compact rows (32px tall) too. */}
      <button ref={button} type="button" popoverTarget={id} onClick={place} aria-label={label} title="More" className={triggerClassName ?? `${rowButton} relative w-11 shrink-0 px-0 after:absolute after:left-1/2 after:top-1/2 after:size-11 after:-translate-x-1/2 after:-translate-y-1/2`}>
        {trigger ?? <MoreIcon className="size-5" />}
      </button>
      {/* An item closes the menu when chosen: a link navigates, a button runs (and asks first, in its own dialog, if it must). */}
      <div
        ref={menu}
        id={id}
        popover="auto"
        onClick={(e) => (e.target as HTMLElement).closest("a,button") && menu.current?.hidePopover()}
        className={`fixed inset-auto m-0 min-w-44 not-data-ready:invisible flex-col gap-1 rounded-control border border-hairline bg-card p-1 text-text shadow-lift ${popIn} [&:popover-open]:flex *:w-full *:justify-start *:border-0 *:not-[.text-bad]:text-text`}
      >
        {children}
      </div>
    </>
  );
}

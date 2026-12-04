"use client";

import { useEffect, useRef, useState } from "react";

// The sticky top bar on a phone (AdminShell): what scrolls under it is out of sight.
const TOP_BAR = 56;

// Whether the header's buttons have gone up past the top bar: scrolled away, not just below the screen on a short one.
export const scrolledPast = (e: { isIntersecting: boolean; boundingClientRect: { bottom: number }; rootBounds: { top: number } | null }) => !e.isIntersecting && e.boundingClientRect.bottom <= (e.rootBounds?.top ?? TOP_BAR);

// A record's Call and WhatsApp in reach on a phone (#300): `children` are the header's buttons, as they are; once they scroll away under
// the top bar, `bar` shows in a strip docked on the tab bar, in the safe area, and goes when they come back. It only appears (a short
// fade, none with reduced motion), never slides. Not from 1024px, where there is no tab bar and the page header stays put.
export function ContactBar({ bar, className, children }: { bar: React.ReactNode; className?: string; children: React.ReactNode }) {
  const watched = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = watched.current;
    if (!el) return;
    const o = new IntersectionObserver(([e]) => setShow(scrolledPast(e)), { rootMargin: `-${TOP_BAR}px 0px 0px 0px` });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <>
      <div ref={watched} className={className}>
        {children}
      </div>
      {/* data-contact-bar: the page keeps room for it at its foot, and the demo pill sits above it (globals.css, DemoBar). Under the tab
          bar's layer (z-30), with room at its foot for the + that rises over the tab bar's edge. */}
      <div data-contact-bar hidden={!show} className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 border-t border-hairline bg-surface/90 pb-7 pt-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] backdrop-blur-xl transition-opacity duration-150 starting:opacity-0 motion-reduce:transition-none reduce-transparency:bg-surface reduce-transparency:backdrop-blur-none lg:hidden">
        <div className="mx-auto max-w-xl">{bar}</div>
      </div>
    </>
  );
}

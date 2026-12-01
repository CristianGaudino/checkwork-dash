"use client";

import { useLayoutEffect } from "react";
import { DRAWN_FOR_HEADER } from "@/lib/tenancy/drawn-for";

// Every server action this tab sends says which dealer its page was drawn for (src/lib/tenancy/drawn-for.ts). Next sends an action with
// the window's fetch and no way to add a header, so this wraps fetch once and adds it to requests that carry Next's action header.
// shortcut: a form posted before the page hydrates goes without it and is not checked; fine while that window is a moment after load.
let drawnFor = "";
if (typeof window !== "undefined") {
  const plain = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const h = new Headers(init?.headers);
    if (!drawnFor || !h.has("next-action")) return plain(input, init);
    h.set(DRAWN_FOR_HEADER, drawnFor);
    return plain(input, { ...init, headers: h });
  };
}

// A layout effect, so it is set before any page's own effects send an action.
export function DealerStamp({ id }: { id: string }) {
  useLayoutEffect(() => {
    drawnFor = id;
  }, [id]);
  return null;
}

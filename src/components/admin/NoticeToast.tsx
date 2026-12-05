"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { showToast, type ToastLink } from "@/components/toast";

// A result that came back in the address (a server action redirects with ?notice= or ?saved=) said in the toast, the one feedback style
// (#301), then taken out of the address so a reload or Back does not say it again. `params` are the address's keys that carry it; the page
// works out `text` from them, so it only ever says what it knows. Keyed on their values, so the same result twice in a row is said twice.
export function NoticeToast({ text, link, params }: { text: string; link?: ToastLink; params: string[] }) {
  const sp = useSearchParams();
  const key = params.map((p) => sp.get(p) ?? "").join("\n");
  useEffect(() => {
    if (!key.trim()) return;
    showToast(text, undefined, link);
    const url = new URL(window.location.href);
    for (const p of params) url.searchParams.delete(p);
    window.history.replaceState(null, "", url);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per result in the address; text, link and params come with it
  }, [key]);
  return null;
}

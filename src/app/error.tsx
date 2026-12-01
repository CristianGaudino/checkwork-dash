"use client";

import { adminButton } from "@/components/admin/kit";
import { CONNECTION_ERROR } from "@/lib/copy";
import { DEALER_SWITCHED, DEALER_SWITCHED_DIGEST } from "@/lib/tenancy/drawn-for";

// A dashboard page that failed to load: inside the dashboard's frame, so its menu stays (the site's own error screen would replace the
// whole frame). Nothing is logged: the error and the URL are request data. A save refused because the dealer was switched in another tab
// (src/lib/tenancy/drawn-for.ts) says so, and Reload draws the page for the dealer now open.
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  const switched = (error as { digest?: unknown } | null)?.digest === DEALER_SWITCHED_DIGEST;
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
      <h1 className="text-display font-bold">{switched ? "Not saved" : "Something went wrong"}</h1>
      <p className="max-w-[45ch] text-body text-text-2">{switched ? DEALER_SWITCHED : CONNECTION_ERROR}</p>
      <button type="button" onClick={() => (switched ? window.location.reload() : retry())} className={`mt-2 ${adminButton}`}>
        {switched ? "Reload" : "Try again"}
      </button>
    </div>
  );
}

import { redirect } from "next/navigation";
import { DealerChooser } from "@/components/admin/DealerChooser";
import { PageHeader } from "@/components/admin/kit";
import { safeNext } from "@/lib/auth/gate";
import { dealerAccess } from "@/lib/tenancy/membership";

export const metadata = { title: "Switch dealer" };

// Where a push notification opens (src/lib/admin/notifications.ts): its dealer, then its page. Only a path on this site (safeNext, the same
// rule as sign-in's `next`): anything else goes to the overview. A GET never switches dealer ("No GET changes state", docs/decisions.md):
// for the dealer already open it goes straight to the page; for another of the person's dealers it offers that one, and the switch is the
// chooser's POST (src/app/dealers/actions.ts), which checks the membership again. One they are not a member of goes to the overview.
// Signed out under our sign-in (a dead session): dealerAccess sends it to sign in first, then back here, so the tap still reaches its lead.
export default async function Page({ searchParams }: { searchParams: Promise<{ dealer?: string | string[]; to?: string | string[] }> }) {
  const q = await searchParams;
  const to = safeNext(q.to);
  const a = await dealerAccess();
  if (a.state === "ok" && a.dealer.id === q.dealer) redirect(to);
  const choice = a.state === "ok" ? a.choices.find((c) => c.id === q.dealer) : undefined;
  if (!choice) redirect("/");
  return (
    <>
      <PageHeader title="Switch dealer" />
      <div className="flex max-w-sm flex-col gap-3">
        <p className="text-body text-text-2">This is for {choice.name}.</p>
        <DealerChooser choices={[choice]} to={to} />
      </div>
    </>
  );
}

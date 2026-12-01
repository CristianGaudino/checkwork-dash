"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { safeNext } from "@/lib/auth/gate";
import { requireStaff } from "@/lib/staff";
import { dealerAccess, pickDealer } from "@/lib/tenancy/membership";

// Opens one of the dealers the signed-in person works at. Only one they are a member of: the id the form sends is checked against their
// memberships, and the cookie it sets is only a preference, checked again on every request (src/lib/tenancy/membership.ts).
// Then the overview, or `to` when the form says (a notification's page): only a path on this site (safeNext, as sign-in's `next`).
export async function chooseDealerAction(data: FormData) {
  await requireStaff("choosing"); // signed in, and at a dealer: the chooser runs before one is open
  const id = String(data.get("dealer") ?? "");
  const a = await dealerAccess();
  const choices = a.state === "ok" || a.state === "choose" ? a.choices : [];
  if (!choices.some((c) => c.id === id)) notFound();
  await pickDealer(id);
  revalidatePath("/", "layout"); // the whole frame, menu and name included, is drawn again for the dealer just opened
  redirect(safeNext(data.get("to")));
}

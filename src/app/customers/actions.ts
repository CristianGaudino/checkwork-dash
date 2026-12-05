"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/admin/activity";
import { alertsStore, customersStore } from "@/lib/admin/collections";
import { pauseAlert } from "@/lib/admin/customers-stop";
import { doNotContactCheck, stopContact } from "@/lib/admin/do-not-contact";
import { appendNote, changeNote } from "@/lib/admin/notes";
import { fieldErrors } from "@/lib/admin/validation";
import { EMAIL_INVALID } from "@/lib/copy";
import { CONTACT_ERROR, LIMITS, phoneError, tooLong } from "@/lib/leads/constants";
import { requireStaff } from "@/lib/staff";

// A stock alert's consent only goes one way here: staff can stop an alert (the person asked, by phone or in person), never start one
// again. Only the person can sign up again, on the website. Restarting it for them would send marketing they did not agree to.

export async function pauseAlertAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  await pauseAlert(id);
  revalidatePath("/customers");
}

export async function removeAlertAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await alertsStore.get(id))) return;
  await alertsStore.remove(id);
  await logActivity("customers", "Deleted a stock alert", { kind: "alert", id });
  revalidatePath("/customers");
}

// The customer asked not to be contacted (by phone, in person, or replying to a message): on the do-not-contact list, marketing consent off
// (#280). One way, as an alert's stop: only the customer can agree to marketing again.
export async function stopContactAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  await stopContact(String(id), "staff");
  revalidatePath(`/customers/${id}`);
}

// A customer's email, phone and marketing consent, changed by staff (#302): what they told the team in person or on the phone. Consent
// turned on for someone on the do-not-contact list (by the old or the new email or phone) is refused: only they can agree again (#280).
const NO_CONSENT = "They asked not to be contacted. Only they can agree to marketing again.";
const details = z.object({
  email: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().toLowerCase().email(EMAIL_INVALID).max(LIMITS.email, tooLong(LIMITS.email)).optional()),
  phone: z.string().trim().max(LIMITS.phone, tooLong(LIMITS.phone)).superRefine((v, ctx) => {
    const message = v ? phoneError(v) : undefined;
    if (message) ctx.addIssue({ code: "custom", message });
  }),
});
export type CustomerState = { errors?: Record<string, string>; saved?: number } | undefined;
export async function saveCustomerAction(id: string, _prev: CustomerState, data: FormData): Promise<CustomerState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const r = details.safeParse({ email: data.get("email") ?? "", phone: data.get("phone") ?? "" });
  if (!r.success) return { errors: fieldErrors(r.error) };
  const [email, phone, consent] = [r.data.email ?? "", r.data.phone, data.get("marketingConsent") === "on"];
  if (!email && !phone) return { errors: { phone: CONTACT_ERROR } };
  const c = await customersStore.get(id);
  if (!c) return { errors: { email: "This customer is no longer on file" } };
  if (consent && (await (await doNotContactCheck())([c, { email, phone }]))) return { errors: { marketingConsent: NO_CONSENT } };
  await customersStore.update(id, (x) => ({ ...x, email, phone, marketingConsent: consent })); // on the record as it is now: a note added meanwhile stays
  // What changed, never the values: the activity history holds no personal data.
  const changed = [email !== c.email && "email", phone !== c.phone && "phone"].filter(Boolean);
  const ref = { kind: "customer" as const, id };
  if (changed.length) await logActivity("customers", `Changed the customer's ${changed.join(" and ")}`, ref);
  if (consent !== c.marketingConsent) await logActivity("customers", consent ? "Recorded that the customer agreed to marketing" : "Recorded that the customer wants no marketing", ref);
  revalidatePath(`/customers/${id}`);
  return { saved: Date.now() };
}

export async function addCustomerNoteAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await appendNote(customersStore, id, data))) return;
  await logActivity("customers", "Added a note to the customer", { kind: "customer", id }); // never the note itself
  revalidatePath(`/customers/${id}`);
}

// A note on the customer changed or deleted (#298's rule): by anyone on the team, a note the site wrote only by an owner or manager (changeNote). Logged without the note.
export async function editCustomerNoteAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await changeNote(customersStore, id, data))) return { error: "That note can't be changed." };
  await logActivity("customers", "Edited a note on the customer", { kind: "customer", id });
  revalidatePath(`/customers/${id}`);
}
export async function deleteCustomerNoteAction(id: string, data: FormData) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await changeNote(customersStore, id, data, true))) return { error: "That note can't be deleted." };
  await logActivity("customers", "Deleted a note on the customer", { kind: "customer", id });
  revalidatePath(`/customers/${id}`);
}

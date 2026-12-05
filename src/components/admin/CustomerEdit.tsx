"use client";

import { Field, FormActions, adminButton, adminInput } from "@/components/admin/kit";
import { DialogCancel } from "@/components/admin/Dialog";
import { EditDialog, useDoneOnSave } from "@/components/admin/EditDialog";
import { useKeptForm } from "@/components/admin/useKeptForm";
import { BUSY } from "@/components/admin/ActButton";
import { LIMITS } from "@/lib/leads/constants";
import type { CustomerState } from "@/app/customers/actions";

type Act = (prev: CustomerState, data: FormData) => Promise<CustomerState>;

// A customer's email, phone and marketing consent, read on their page and changed in the house dialog (#302). `stopped`: on the
// do-not-contact list, so the consent box is off and says why. The server checks it all again.
export function CustomerEdit({ act, email, phone, consent, stopped }: { act: Act; email: string; phone: string; consent: boolean; stopped: boolean }) {
  return (
    <EditDialog title="Customer details" what="customer details" saved="Saved">
      {(done) => <CustomerForm act={act} email={email} phone={phone} consent={consent} stopped={stopped} done={done} />}
    </EditDialog>
  );
}

function CustomerForm({ act, email, phone, consent, stopped, done }: { act: Act; email: string; phone: string; consent: boolean; stopped: boolean; done: () => void }) {
  const [state, form, pending] = useKeptForm<CustomerState>(act, undefined);
  useDoneOnSave(state, pending, done);
  const errors = state?.errors ?? {};
  return (
    <form {...form} className="flex flex-col gap-4" noValidate>
      <Field label="Email" error={errors.email}>
        <input name="email" type="email" autoComplete="off" maxLength={LIMITS.email} defaultValue={email} data-autofocus aria-invalid={Boolean(errors.email)} className={adminInput} />
      </Field>
      <Field label="Phone" error={errors.phone}>
        <input name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={LIMITS.phone} defaultValue={phone} aria-invalid={Boolean(errors.phone)} className={adminInput} />
      </Field>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-11 items-center gap-3 text-body">
          <input type="checkbox" name="marketingConsent" defaultChecked={consent && !stopped} disabled={stopped} className="size-5 shrink-0 accent-accent" />
          They agreed to offers and reminders
        </label>
        {stopped && !errors.marketingConsent && <span className="text-meta text-text-2">They asked not to be contacted. Only they can agree again.</span>}
        {errors.marketingConsent && <span role="alert" className="text-meta text-destructive">{errors.marketingConsent}</span>}
      </div>
      <FormActions>
        <DialogCancel />
        <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>
          {pending ? "Saving" : "Save"}
        </button>
      </FormActions>
    </form>
  );
}

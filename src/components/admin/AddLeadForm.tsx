"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useKeptForm } from "@/components/admin/useKeptForm";
import { showToast } from "@/components/toast";
import { Select } from "@/components/Select";
import { Choice, Field, adminButton, adminButtonQuiet, adminInput } from "@/components/admin/kit";
import { BUSY } from "@/components/admin/ActButton";
import { CarPicker } from "@/components/admin/CarPicker";
import { PersonPicker } from "@/components/admin/PersonPicker";
import { addLeadAction, type AddLeadState } from "@/app/leads/actions";
import { LIMITS } from "@/lib/leads/constants";
import type { CarCard } from "@/lib/admin/car-cards";

// Add a lead (#294): a phone call or a walk-in, on one short form. Who they are and how to reach them first, then what they want, the car
// if there is one (the photo cards the test drive booking uses, behind a button so the form stays short), how they got in touch and who has
// it. The server checks it all again; once added, the lead opens. `types` and `sources`: the choices, worded, from the page (the record
// store's words stay on the server).
type Options = [string, string][];
export function AddLeadForm({ cars, team, me, types, sources }: { cars: CarCard[]; team: string[]; me: string; types: Options; sources: Options }) {
  const router = useRouter();
  const [state, action, pending] = useKeptForm<AddLeadState>(async (prev, data) => {
    const r = await addLeadAction(prev, data);
    if (r?.id) {
      showToast("Lead added");
      router.push(`/leads/${r.id}`);
    }
    return r;
  }, undefined);
  const e = state?.errors ?? {};
  const [source, setSource] = useState(sources[0][0]);
  const [car, setCar] = useState("");
  const [picking, setPicking] = useState(false);
  const picked = cars.find((c) => c.slug === car);
  return (
    <form {...action} noValidate className="grid max-w-3xl grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label="Name" error={e.name} className="sm:col-span-2">
        <input name="name" className={adminInput} autoComplete="off" maxLength={LIMITS.name} />
      </Field>
      <Field label="Phone" hint="A phone or an email is enough" error={e.phone}>
        <input name="phone" type="tel" className={adminInput} autoComplete="off" maxLength={LIMITS.phone} />
      </Field>
      <Field label="Email" error={e.email}>
        <input name="email" type="email" className={adminInput} autoComplete="off" maxLength={LIMITS.email} />
      </Field>
      <Field label="What they want" error={e.type}>
        <Select name="type" label="What they want" defaultValue="enquiry" options={types} />
      </Field>
      <Field label="Salesperson">
        <PersonPicker label="Salesperson" team={team} value={team.includes(me) ? me : ""} me={me} />
      </Field>
      <Field label="What they said (optional)" error={e.message} className="sm:col-span-2">
        <textarea name="message" maxLength={LIMITS.message} className={`${adminInput} h-auto min-h-24 py-2`} />
      </Field>
      <Choice name="source" legend="How they got in touch" value={source} onChange={setSource} options={sources} error={e.source} className="sm:col-span-2" />

      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="mb-1 text-meta font-semibold">Car (optional)</legend>
        <input type="hidden" name="carSlug" value={car} />
        {picked && !picking ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-0 flex-1 text-body">{picked.title}</span>
            <button type="button" onClick={() => setPicking(true)} className={adminButtonQuiet}>Change</button>
            <button type="button" onClick={() => setCar("")} className={adminButtonQuiet}>Remove</button>
          </div>
        ) : picking ? (
          <CarPicker
            cars={cars}
            value={car}
            onPick={(slug) => {
              setCar(slug);
              setPicking(false);
            }}
          />
        ) : (
          <button type="button" onClick={() => setPicking(true)} className={`${adminButtonQuiet} self-start`}>Choose a car</button>
        )}
        {e.carSlug && <span role="alert" className="text-meta text-destructive">{e.carSlug}</span>}
      </fieldset>

      <div className="flex justify-end border-t border-hairline pt-4 sm:col-span-2">
        <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>
          {pending ? "Adding" : "Add lead"}
        </button>
      </div>
    </form>
  );
}

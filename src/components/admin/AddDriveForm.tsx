"use client";

import { useDealerFacts } from "@/components/DealerFacts";
import { driveTimes } from "@/lib/leads/constants";
import { useKeptForm } from "@/components/admin/useKeptForm";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Stepper, useStepFade, useStepHeading } from "@/components/leads/Stepper";
import { showToast } from "@/components/toast";
import { Field, FormActions, adminButton, adminButtonQuiet, adminInput } from "@/components/admin/kit";
import { BUSY } from "@/components/admin/ActButton";
import { DialogCancel } from "@/components/admin/Dialog";
import { EditDialog } from "@/components/admin/EditDialog";
import { PersonPicker } from "@/components/admin/PersonPicker";
import { CarPicker } from "@/components/admin/CarPicker";
import { SlotPicker } from "@/components/admin/SlotPicker";
import { addDriveAction, findCustomersAction, moveDriveAction, type DriveFormState } from "@/app/test-drives/actions";
import type { CarCard } from "@/lib/admin/car-cards";
import { DRIVE_LIMITS, drivePhoneError } from "@/lib/admin/drives";
import { NAME_REQUIRED } from "@/lib/copy";
import { slugId } from "@/lib/admin/stock-admin-pure";
import { firstOpen } from "@/lib/admin/slots";
import { dublinDateTime, fmtDay } from "@/lib/admin/format";

// What the slot picker is given (slotData on the server, `taken` by car id) and the length of a slot from Settings.
export type Slots = { days: string[]; taken: Record<string, string[]>; now: string; windowMin: number };

const STEPS = ["Choose a car", "Choose a time", "Who is driving"]; // worded as the post wizard's steps
// The step a server error belongs to, so a refused booking opens where it can be fixed.
const stepOf = (e: Record<string, string>) => (e.carSlug ? 0 : e.date || e.time ? 1 : 2);

// A booking taken by phone or at the desk, in three steps: the car from photo cards, a free time from the picker (the car's other bookings
// and past times cannot be picked), then the customer and who takes them out. Every field stays in one form. The server checks it all
// again and refuses a clash; once booked, the booking opens. `person`: the name and number filled in, from a lead
// (with its id, so booking moves the lead on) or a past booking (Rebook).
export function BookDriveForm({ cars, team, me, slots, initialCar, person }: { cars: CarCard[]; team: string[]; me: string; slots: Slots; initialCar: string; person?: { leadId?: string; name: string; phone: string; email: string } }) {
  const router = useRouter();
  const start = cars.some((c) => c.slug === initialCar) ? initialCar : "";
  const [step, setStep] = useState(start ? 1 : 0);
  // A refused booking goes back to the step with the problem; a booking made opens on its own page.
  const [state, action, pending] = useKeptForm<DriveFormState>(async (prev, data) => {
    const r = await addDriveAction(prev, data);
    if (r?.errors) setStep(stepOf(r.errors));
    if (r?.done) {
      showToast(r.done);
      router.push(`/test-drives/${r.id}`);
    }
    return r;
  }, undefined);
  // A field showing an error is checked again as it is typed in, so the error goes once it is fixed. `of`: the answer these checks follow.
  const [fixes, setFixes] = useState<{ of?: DriveFormState; e: Record<string, string | undefined> }>({ e: {} });
  const e = { ...state?.errors, ...(fixes.of === state ? fixes.e : {}) };
  const recheck = ({ target: t }: React.ChangeEvent<HTMLElement>) => {
    if (!(t instanceof HTMLInputElement) || !state?.errors?.[t.name]) return;
    const error = t.name === "name" ? (t.value.trim() ? undefined : NAME_REQUIRED) : t.name === "phone" ? drivePhoneError(t.value) : t.name === "email" && t.value.trim() ? state.errors.email : undefined; // email stays wrong until the server checks it again: the browser's rule is looser than the server's
    setFixes({ of: state, e: { ...(fixes.of === state ? fixes.e : {}), [t.name]: error } });
  };
  const [car, setCar] = useState(start);
  // The picker opens on the car's first day with a free time, never on a day with nothing left (#238), and no time picked: the customer's.
  const { hours } = useDealerFacts();
  const firstFor = (slug: string) => ({ date: firstOpen(slots.days, slots.taken[slugId(slug)] ?? [], slots.windowMin, slots.now, (d) => driveTimes(d, hours))?.date ?? slots.days[0] ?? "", time: "" });
  // Someone already on file, picked from the search: fills in the name, phone and email (the fields are drawn afresh with them).
  const [found, setFound] = useState<Person>();
  const who = found ?? person;
  const [when, setWhen] = useState(() => firstFor(start));

  const heading = useStepHeading(step);
  const fade = useStepFade(step);

  const picked = cars.find((c) => c.slug === car);
  return (
    <form {...action} noValidate className="flex max-w-3xl flex-col gap-5">
      <Stepper titles={STEPS} step={step} headingRef={heading} />
      <input type="hidden" name="carSlug" value={car} />
      {person?.leadId && <input type="hidden" name="leadId" value={person.leadId} />}

      <section hidden={step !== 0} className={fade}>
        <CarPicker
          cars={cars}
          value={car}
          onPick={(slug) => {
            if (slug !== car) setWhen(firstFor(slug)); // another car has other free times
            setCar(slug);
            setStep(1);
          }}
        />
        {e.carSlug && <p className="mt-2 text-meta text-destructive">{e.carSlug}</p>}
      </section>

      <section hidden={step !== 1} className={`flex flex-col gap-4 ${fade}`}>
        {picked && <p className="text-body text-text-2">{picked.title}</p>}
        <SlotPicker key={car} days={slots.days} taken={slots.taken[slugId(car)] ?? []} windowMin={slots.windowMin} now={slots.now} date={when.date} time={when.time} onChange={(date, time) => setWhen({ date, time })} errors={{ date: e.date, time: e.time }} />
      </section>

      <section hidden={step !== 2} onChange={recheck} className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${fade}`}>
        {/* What was picked in the first two steps, read before booking; Back changes it. */}
        {picked && when.time && (
          <p className="text-body sm:col-span-2">
            <span className="font-semibold">{picked.title}</span>
            <span className="text-text-2">
              {" "}
              · {fmtDay(when.date)}, {when.time}
            </span>
          </p>
        )}
        {!person && <FindCustomer onPick={setFound} />}
        <Field label="Name" error={e.name}>
          <input key={found?.id} name="name" defaultValue={who?.name} className={adminInput} autoComplete="off" maxLength={DRIVE_LIMITS.name} />
        </Field>
        <Field label="Phone" error={e.phone}>
          <input key={found?.id} name="phone" type="tel" defaultValue={who?.phone} className={adminInput} autoComplete="off" maxLength={DRIVE_LIMITS.phone} />
        </Field>
        <Field label="Email (optional)" error={e.email}>
          <input key={found?.id} name="email" type="email" defaultValue={who?.email} className={adminInput} autoComplete="off" />
        </Field>
        <Field label="Who takes them out">
          <PersonPicker label="Who takes them out" team={team} value={team.includes(me) ? me : ""} me={me} />
        </Field>
        <Field label="Notes (optional)" className="sm:col-span-2">
          <input name="notes" maxLength={DRIVE_LIMITS.notes} className={adminInput} />
        </Field>
      </section>

      {/* Step 1 has no buttons (picking a car moves on), so no empty divider either. */}
      <div className={`${step > 0 ? "flex" : "hidden"} flex-wrap items-center justify-end gap-3 border-t border-hairline pt-4`}>
        {step > 0 && (
          <button type="button" onClick={() => setStep(step - 1)} className={adminButtonQuiet}>
            Back
          </button>
        )}
        {step === 1 && (
          <button type="button" disabled={!when.time} onClick={() => setStep(2)} className={`${adminButton} disabled:opacity-50`}>
            Next
          </button>
        )}
        {step === 2 && (
          <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>
            {pending ? "Booking" : "Book test drive"}
          </button>
        )}
      </div>
    </form>
  );
}

type Person = Awaited<ReturnType<typeof findCustomersAction>>[number];

// Someone already on file, found by name, phone or email as it is typed (findCustomersAction, a few at a time), so a returning customer
// is not typed in again. Picking one fills the form; the search clears. Not a form field: it sends nothing with the booking.
function FindCustomer({ onPick }: { onPick: (p: Person) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; people: Person[] }>({ q: "", people: [] });
  const [, start] = useTransition();
  const latest = useRef("");
  const search = (v: string) => {
    setQ(v);
    latest.current = v;
    if (v.trim().length < 2) return;
    start(async () => {
      const people = await findCustomersAction(v);
      if (latest.current === v) setHits({ q: v, people }); // an answer to what was typed before is dropped
    });
  };
  const shown = hits.q === q ? hits.people : [];
  return (
    <div className="flex flex-col gap-1 sm:col-span-2">
      <label htmlFor="find-customer" className="text-meta font-semibold">
        Find a customer
      </label>
      <input id="find-customer" type="search" value={q} onChange={(e) => search(e.target.value)} placeholder="Name, phone or email" autoComplete="off" className={adminInput} />
      {q.trim().length >= 2 && hits.q === q && (
        <ul aria-label="Customers found" className="-mx-2 flex flex-col">
          {shown.length === 0 && <li className="px-2 py-2 text-meta text-text-2">No one found. Fill in their details below.</li>}
          {shown.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => (onPick(p), setQ(""))} className="flex min-h-11 w-full flex-wrap items-center gap-x-3 rounded-control px-2 text-left text-body hover:bg-hairline">
                <span className="font-medium">{p.name}</span>
                <span className="text-meta text-text-2 tabular-nums">{[p.phone, p.email].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Moving a booking: a new free time for the same car, by the same rules as a new one, in the house dialog (#141) opened from the booking or
// a row's menu (`inMenu`). `startsAt`: its time now, left free in `slots` (the page's own slots, shared by every row).
export function MoveDrive({ id, carSlug, startsAt, slots, inMenu = false }: { id: string; carSlug: string; startsAt: number; slots: Slots; inMenu?: boolean }) {
  const own = dublinDateTime(startsAt);
  const taken = (slots.taken[slugId(carSlug)] ?? []).filter((t) => t !== own);
  return (
    <EditDialog title="Change the time" text="A free time for the same car" label="Change time" portal={inMenu}>
      {(done) => <MoveDriveForm id={id} taken={taken} slots={slots} done={done} />}
    </EditDialog>
  );
}

function MoveDriveForm({ id, taken, slots, done }: { id: string; taken: string[]; slots: Slots; done: () => void }) {
  const router = useRouter();
  const [when, setWhen] = useState({ date: "", time: "" });
  const [state, action, pending] = useKeptForm<DriveFormState>(async (prev, data) => {
    const r = await moveDriveAction(id, prev, data);
    if (r?.done) {
      showToast(r.done);
      done();
      router.refresh();
    }
    return r;
  }, undefined);
  return (
    <form {...action} noValidate className="flex flex-col gap-4">
      <SlotPicker days={slots.days} taken={taken} windowMin={slots.windowMin} now={slots.now} date={when.date} time={when.time} onChange={(date, time) => setWhen({ date, time })} errors={state?.errors} />
      <FormActions>
        <DialogCancel />
        <button type="submit" disabled={pending || !when.time} aria-busy={pending || undefined} className={`${adminButton} ${BUSY} disabled:opacity-50`}>
          {pending ? "Moving" : "Move"}
        </button>
      </FormActions>
    </form>
  );
}

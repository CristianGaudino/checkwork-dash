"use client";

import { useKeptForm } from "@/components/admin/useKeptForm";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { RegLookup } from "@/components/leads/RegLookup";
import { useLeaveGuard } from "@/components/admin/useLeaveGuard";
import { Select } from "@/components/Select";
import { Field, FormActions, Panel, adminButton, adminButtonQuiet, adminInput, rowButton } from "@/components/admin/kit";
import { DialogCancel } from "@/components/admin/Dialog";
import { useDoneOnSave } from "@/components/admin/EditDialog";
import { BUSY } from "@/components/admin/ActButton";
import { AITextarea } from "@/components/admin/AIWriter";
import { NewCarPhotos, type PickedPhoto } from "@/components/admin/CarPhotos";
import { saveCarAction } from "@/app/stock/actions";
import { lookupRegStaffAction } from "@/app/reg-action";
import { CAR_FIELDS, FIELD_GROUPS, reducedFrom } from "@/lib/admin/car-fields";
import { ChevronDownIcon } from "@/components/stock/icons";
import { card } from "@/components/ui";
import { addMonths, dublinDay, fmtDay, fmtEur, isIsoMonth, monthChoices } from "@/lib/admin/format";
import { PLUG_FUELS, TEXT_LIMITS, type Car, type Fuel } from "@/lib/stock/types";
import type { WriteRequest } from "@/lib/ai/tasks";
import type { CarFormState } from "@/app/stock/actions";

type Group = (typeof FIELD_GROUPS)[number];

// The parts of the form: a plainer name on screen, and the anchor the car page's links go to.
const GROUP_TITLES: Partial<Record<(typeof FIELD_GROUPS)[number], string>> = { Basics: "About the car" };
const GROUP_IDS: Record<(typeof FIELD_GROUPS)[number], string> = { Basics: "basics", Price: "price", Details: "details", "Battery and charging": "battery", "Description and equipment": "description" };
// A saved car opens on its price (the most changed box); the long parts fold under headings that open. A new car folds only its details,
// which the registration lookup mostly fills.
const EDIT_GROUPS = ["Price", ...FIELD_GROUPS.filter((g) => g !== "Price")] as const;
const folded = (group: (typeof FIELD_GROUPS)[number], editing: boolean) => group === "Details" || (editing && group === "Description and equipment");

// What Write with AI sends for the description: the form's boxes, or nothing until the make and model are in (the writer then says so).
const carRequest = (form: HTMLFormElement | null | undefined): WriteRequest | null => {
  if (!form) return null;
  const fields = Object.fromEntries(CAR_FIELDS.map((c) => [c.name, String(new FormData(form).get(c.name) ?? "").trim()]));
  return fields.make && fields.model ? { task: "carDescription", fields } : null;
};

// The text boxes' lengths, as car-form.ts allows them: the browser stops there, the server still checks.
const MAX_LENGTH: Record<string, number> = { make: 40, model: 60, variant: TEXT_LIMITS.variant, reg: 12, bodyType: 40, colour: 40, description: TEXT_LIMITS.description };

// The NCT expiry choices: a year back (an expired NCT) to four years on (a new car's first test), plus the car's own month if outside that.
const monthOptions = (current: string): (readonly [string, string])[] => {
  const months = monthChoices(addMonths(dublinDay(), -12).slice(0, 7), 61);
  return [["", "Not set"], ...(current && !months.some(([m]) => m === current) ? [[current, isIsoMonth(current) ? fmtDay(`${current}-01`, "monthYear") : current] as const] : []), ...months];
};

// Add or edit a car. Every box comes from CAR_FIELDS; the server checks it again (car-form.ts), and a bad box comes back with its message.
// `car` is the car being edited, or none for a new one, and `at` when it was last written: the save is refused if it changed since.
// `cost` is only given to staff with the margins permission, and the box is not in the page without it.
// `reg`: a registration to start a new car from (a trade-in taken on a sale).
// `photosMax`: a new car's photos are picked here and go with the form (a saved car's are on its page, apart from the form).
// `suggested`: the suggested price for old stock (owners and managers, #172), offered under the price box to fill it in.
// `only` (#223, a saved car's page): one part of the form in the house dialog, its boxes shown and the others sent unchanged (hidden), with
// Cancel and Save; the save stays on the page and calls `done`. `startPrice`: the price box opens with it (the suggested price's Use it).
export function CarForm({ car, at, cost, reg: startReg = "", photosMax, suggested, only, startPrice, done }: { car?: Car; at?: number; cost?: { eur?: number }; reg?: string; photosMax?: number; suggested?: number; only?: Group; startPrice?: number; done?: () => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [state, action, pending] = useKeptForm<CarFormState>(async (prev, data) => {
    for (const p of photos) {
      data.append("photo", p.blob);
      data.append("photoWidth", String(p.width));
      data.append("photoHeight", String(p.height));
    }
    if (at !== undefined) data.set("at", String(at)); // from the latest render: a photo added or Hide on this page moves it on too
    if (only) data.set("stay", "1");
    return saveCarAction(car?.id ?? null, prev, data);
  }, undefined, form);
  const errors = state?.errors ?? {};
  // What the registration lookup filled in. The boxes are uncontrolled, so a lookup redraws them (`drawn`) from what was typed plus what
  // was found; a box already typed in keeps its value.
  const [found, setFound] = useState<Record<string, string>>({});
  const [drawn, setDrawn] = useState(0);
  const [reg, setReg] = useState(startReg);
  const [price, setPrice] = useState(car ? String(startPrice ?? car.priceEur) : "");
  useDoneOnSave(state, pending, done); // a price of 0 says so as it is typed; a lower one offers the drop
  const onRequest = price.trim() === "0";
  const [fuel, setFuel] = useState<string>(car?.fuel ?? ""); // the battery and charging boxes are for a car with a plug
  const [changed, setChanged] = useState(false); // once anything changes, Save stays in view at the foot of the screen
  const touched = () => setChanged(true);
  // The bar comes up over the foot of the screen: the box being typed in moves up out from under it (globals.css keeps room for it).
  useEffect(() => {
    if (changed && document.activeElement instanceof HTMLElement && form.current?.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: "nearest" });
  }, [changed]);
  // After every refused save, a fold holding a box with a message opens, so the message is never folded away. Set on the element, not as
  // React's `open` prop: a prop left unchanged between saves would not reopen a fold the dealer closed, and one cleared would close it.
  useEffect(() => {
    for (const group of new Set(CAR_FIELDS.filter((f) => state?.errors?.[f.name]).map((f) => f.group))) {
      const fold = form.current?.querySelector<HTMLDetailsElement>(`#${GROUP_IDS[group]} > details`);
      if (fold) fold.open = true;
    }
  }, [state]);
  useLeaveGuard(form); // a menu tap would throw the edits away
  const value = (name: string): string => {
    if (found[name] !== undefined) return found[name];
    if (name === "priceEur" && startPrice !== undefined) return String(startPrice);
    const v = name === "features" ? car?.features?.join("\n") : (car as Record<string, unknown> | undefined)?.[name];
    return v === undefined || v === null ? "" : String(v);
  };
  const fill = (from: Record<string, string | number | undefined>) => {
    const typed = Object.fromEntries([...new FormData(form.current!)].map(([k, v]) => [k, String(v)]));
    const next: Record<string, string> = { ...typed };
    for (const [k, v] of Object.entries(from)) if (v !== undefined && !typed[k]) next[k] = String(v);
    setFound(next);
    setFuel(next.fuel ?? "");
    setDrawn((n) => n + 1);
    touched();
  };

  // A part's boxes. In a dialog (`only`) one column, so the wide boxes' spans are ignored.
  const fieldsOf = (group: Group) => (
          <div className={only ? "flex flex-col gap-4" : "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
            {CAR_FIELDS.filter((f) => f.group === group && f.name !== "wasPriceEur" && (car || f.name !== "reg")).map((f) => f.name === "description" ? (
              // The description has the AI writer under it, so it is not inside the label the other boxes use.
              <div key={f.name} className="flex min-w-0 flex-col gap-1 sm:col-span-2 lg:col-span-3">
                <span className="text-meta font-semibold">{f.label}</span>
                <AITextarea name={f.name} label={f.label} task="carDescription" defaultValue={value(f.name)} rows={5} maxLength={MAX_LENGTH[f.name]} request={(box) => carRequest(box?.form)} />
                {errors[f.name] && <span className="text-meta text-destructive">{errors[f.name]}</span>}
              </div>
            ) : (
              <Field key={f.name} label={f.label} hint={f.name === "priceEur" && onRequest ? "A price of 0 shows as Price on request on the website, with no finance estimate." : f.hint} error={errors[f.name]} className={f.name === "variant" ? "sm:col-span-2 lg:col-span-1" : f.wide ? "sm:col-span-2 lg:col-span-3" : ""}>
                {f.type === "select" ? (
                  <Select name={f.name} defaultValue={value(f.name)} onChange={(v) => (touched(), f.name === "fuel" && setFuel(v))} options={[["", f.name === "condition" ? "Used" : "Not set"], ...f.options!.filter(([v]) => !(f.name === "condition" && v === "used"))]} />
                ) : f.type === "month" ? (
                  <Select name={f.name} defaultValue={value(f.name)} onChange={touched} options={monthOptions(value(f.name))} />
                ) : f.type === "textarea" ? (
                  <textarea name={f.name} defaultValue={value(f.name)} rows={f.name === "features" ? 6 : 5} className={`${adminInput} h-auto py-2`} />
                ) : (
                  <input name={f.name} type={f.type} step={f.step} inputMode={f.type !== "number" ? undefined : f.step ? "decimal" : "numeric"} defaultValue={value(f.name)} maxLength={MAX_LENGTH[f.name]} {...(f.name === "reg" && { autoCapitalize: "characters", spellCheck: false })} onInput={f.name === "priceEur" ? (e) => setPrice(e.currentTarget.value) : undefined} aria-invalid={errors[f.name] ? true : undefined} className={adminInput} />
                )}
              </Field>
            ))}
            {group === "Price" && cost && (
              <div id="cost" className="flex scroll-mt-24">
                <Field label="Cost price (€)" hint="Only people who see margins see this" error={errors.costEur} className="flex-1">
                  <input name="costEur" type="number" min={0} step={50} inputMode="numeric" defaultValue={cost.eur ?? ""} className={adminInput} />
                </Field>
              </div>
            )}
            {group === "Price" && car && <PriceDrop car={car} price={price} suggested={suggested} onUse={(n) => {
              const box = form.current?.querySelector<HTMLInputElement>("input[name=priceEur]");
              if (box) box.value = String(n);
              setPrice(String(n));
              touched();
            }} />}
          </div>
  );

  // One part in the house dialog (`only`): the other boxes go with it as they are, so the server checks and saves the whole car as before.
  // A message for a box not shown here (a value saved before a rule changed) is said above the buttons, so a refused save is never silent.
  if (only) {
    const here = (k: string) => CAR_FIELDS.some((f) => f.group === only && f.name === k) || (only === "Price" && k === "costEur");
    const elsewhere = Object.entries(errors).filter(([k]) => k !== "stale" && !here(k)).map(([, m]) => m);
    return (
      <form {...action} onInput={touched} className="flex flex-col gap-4" noValidate>
        {CAR_FIELDS.filter((f) => f.group !== only && f.name !== "wasPriceEur").map((f) => <input key={f.name} type="hidden" name={f.name} value={value(f.name)} />)}
        {only !== "Price" && <input type="hidden" name="wasPriceEur" value={value("wasPriceEur")} />}
        {only !== "Price" && cost && <input type="hidden" name="costEur" value={cost.eur ?? ""} />}
        {fieldsOf(only)}
        {[errors.stale, ...elsewhere].filter(Boolean).map((m) => <p key={m} role="alert" className="text-body text-destructive">{m}</p>)}
        <FormActions>
          <DialogCancel />
          <button type="submit" disabled={pending} aria-busy={pending || undefined} className={`${adminButton} ${BUSY}`}>{pending ? "Saving" : "Save"}</button>
        </FormActions>
      </form>
    );
  }

  return (
    <form {...action} onInput={touched} className="flex flex-col gap-6" noValidate>
      {/* Adding a car starts from its registration: the lookup fills the basics and details, and every box can still be changed. */}
      {/* The three steps of adding a car, each a heading above its panels. */}
      {!car && <h2 className="-mb-2 text-section font-semibold">1. Look up the registration</h2>}
      {!car && (
        <Panel>
          <p className="max-w-measure text-body text-text-2">It fills in the make, model, year and more. No registration? Fill in the boxes below.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
            <Field label="Registration" error={errors.reg} className="flex-1 sm:max-w-xs">
              <input name="reg" value={reg} aria-invalid={errors.reg ? true : undefined} onChange={(e) => setReg(e.target.value.toUpperCase())} autoCapitalize="characters" spellCheck={false} maxLength={MAX_LENGTH.reg} placeholder="191-KY-1234" className={adminInput} />
            </Field>
            <RegLookup
              reg={reg}
              lookup={lookupRegStaffAction}
              className="h-11 text-meta sm:mt-6 sm:w-44"
              onFound={({ year, car: c }) => fill({ year, make: c?.make, model: c?.model, fuel: c?.fuel, engineLitres: c?.engineLitres, colour: c?.colour, bodyType: c?.bodyType })}
            />
          </div>
        </Panel>
      )}
      {photosMax !== undefined && <h2 className="-mb-2 text-section font-semibold">2. Add photos</h2>}
      {photosMax !== undefined && <NewCarPhotos photos={photos} onChange={(p) => (setPhotos(p), touched())} max={photosMax} error={errors.photos} />}
      {!car && <h2 className="-mb-2 text-section font-semibold">3. Check the details and set the price</h2>}
      <div key={drawn} className="flex flex-col gap-6">
      {(car ? EDIT_GROUPS : FIELD_GROUPS).map((group) => {
        const fields = fieldsOf(group);
        const title = !car && group === "Details" ? "More details (optional)" : (GROUP_TITLES[group] ?? group);
        return (
          // Hidden, not left out, for any other fuel: what was typed comes back if the fuel is changed back. The server drops it on save.
          // Each part has an id, so the car page's links (Price, Details, Description) go straight to it.
          <div key={group} id={GROUP_IDS[group]} className={`scroll-mt-24 ${group === "Battery and charging" && !PLUG_FUELS.includes(fuel as Fuel) ? "hidden" : ""}`}>
            {folded(group, Boolean(car)) ? (
              <details className={`${card} group/fold p-5`}>
                <summary className="-my-2 flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                  <h2 className="text-section font-semibold">{title}</h2>
                  <ChevronDownIcon aria-hidden="true" className="size-5 shrink-0 text-text-2 transition-transform group-open/fold:rotate-180" />
                </summary>
                <div className="mt-4">{fields}</div>
              </details>
            ) : (
              <Panel title={title}>{fields}</Panel>
            )}
          </div>
        );
      })}

      </div>

      {/* Shown, hidden or draft is changed by the buttons at the top of the car's page (Hide from the website, Publish), never by Save
          changes (car-form.ts keeps a saved car's state). A new car is added or kept as a draft by its buttons. */}
      {errors.stale && <p role="alert" className="text-body text-destructive">{errors.stale}</p>}
      {/* Above the phone's tab bar (and the demo bar), so Save is a thumb away wherever the change was made. Bottom right with the main button
          right-most, as New post; reversed rather than reordered, so Enter in a box still presses the main button (the first in the form). */}
      <div data-sticky-save={changed || undefined} className={`flex flex-row-reverse flex-wrap gap-3 ${changed ? "sticky bottom-[calc(var(--demo-bar-h,0px)+4.5rem+env(safe-area-inset-bottom))] z-20 rounded-card border border-hairline bg-card p-3 shadow-lift lg:bottom-[calc(var(--demo-bar-h,0px)+1rem)]" : ""}`}>
        <button type="submit" name={car ? undefined : "listing"} value={car ? undefined : "live"} disabled={pending} className={adminButton}>
          {pending ? "Saving" : car ? "Save changes" : "Add car"}
        </button>
        {!car && (
          <button type="submit" name="listing" value="draft" disabled={pending} className={adminButtonQuiet}>
            Save draft
          </button>
        )}
        <Link href="/stock" className={adminButtonQuiet}>
          Cancel
        </Link>
      </div>
    </form>
  );
}

// The one way to drop a price (#223): type the new price. A lower one is shown on the website as reduced from the old (ticked, untick for a
// plain new price); the earlier price goes with the form. The suggested price for old stock fills the box, and Save changes saves it.
function PriceDrop({ car, price, suggested, onUse }: { car: Car; price: string; suggested?: number; onUse: (n: number) => void }) {
  const [show, setShow] = useState(true);
  const typed = price.trim() === "" ? NaN : Number(price);
  const was = reducedFrom(car, typed);
  const offer = suggested !== undefined && !(typed <= suggested);
  if (!was && !offer) return <input type="hidden" name="wasPriceEur" value="" />;
  return (
    <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
      <input type="hidden" name="wasPriceEur" value={was && show ? was : ""} />
      {was && (
        <label className="flex min-h-11 items-center gap-3 text-body">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="size-5 shrink-0 accent-accent" />
          Show as reduced, was {fmtEur(was)}
        </label>
      )}
      {offer && (
        <p className="flex flex-wrap items-center gap-x-3 text-body text-text-2">
          Suggested price {fmtEur(suggested)}
          <button type="button" onClick={() => onUse(suggested)} className={rowButton}>Use it</button>
        </p>
      )}
    </div>
  );
}

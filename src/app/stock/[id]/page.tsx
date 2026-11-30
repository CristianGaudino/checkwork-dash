import { notFound } from "next/navigation";
import { Columns, Facts, Notice, PageHeader, Panel } from "@/components/admin/kit";
import { CostPanel } from "@/components/admin/ClaimForms";
import { SyncedDescription } from "./SyncedDescription";
import { CarSummary } from "./CarSummary";
import { CarPart } from "./CarPart";
import { CAR_FIELDS, carFields, type FIELD_GROUPS } from "@/lib/admin/car-fields";
import { listing } from "@/lib/stock-source";
import { dealerProfile } from "@/lib/tenancy/current";
import { costsStore, heldFor, prepStore, reservationsStore, salesStore } from "@/lib/admin/collections";
import { RETURN_WINDOW_DAYS, withinReturnWindow } from "@/lib/admin/deposits";
import { fmtAgoOn, fmtDate, fmtDay, fmtEur, fmtNum, isIsoMonth, plural } from "@/lib/admin/format";
import { PrepPanel } from "@/components/admin/PrepPanel";
import { CarPhotos } from "@/components/admin/CarPhotos";
import { CAR_PHOTOS_MAX } from "@/lib/admin/car-photos";
import { adminCar, adminCarAt } from "@/lib/admin/stock-admin";
import { can } from "@/lib/permissions";
import { carName, priceLabel } from "@/lib/stock/format";
import { stockSource } from "@/lib/stock-source";
import { syncStatus } from "@/lib/donedeal/sync";
import { PLUG_FUELS, isReduced, type Car } from "@/lib/stock/types";
import { saveCostAction } from "../actions";
import { suggestedDrop } from "@/lib/admin/overview";
import { HistoryPanel } from "@/components/admin/HistoryPanel";
import { carHistoryStore } from "@/lib/history";
import { checkHistoryAction } from "@/app/history-action";

// The tab names the car, so several open cars can be told apart.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const car = await adminCar((await params).id);
  return { title: car ? carName(car) : "Car" };
}

type Group = (typeof FIELD_GROUPS)[number];
const NOT_SET = "text-text-2";

// A box's value as a row shows it: a choice by its name, a month in words, a number with its thousands, nothing as Not set (or left out).
function shown(car: Car, name: string): string | undefined {
  const f = CAR_FIELDS.find((c) => c.name === name)!;
  const v = (car as unknown as Record<string, unknown>)[name];
  if (v === undefined || v === null || v === "") return name === "condition" ? "Used" : undefined;
  if (f.type === "select") return f.options?.find(([o]) => o === v)?.[1] ?? String(v);
  if (f.type === "month") return isIsoMonth(String(v)) ? fmtDay(`${v}-01`, "monthYear") : String(v);
  if (f.type === "number" && name !== "year") return fmtNum(Number(v));
  return String(v);
}
// A part's rows. `all`: every box, Not set where empty (short parts); otherwise only those filled in (Details, Battery).
type Row = readonly [string, React.ReactNode, string?];
const rows = (car: Car, group: Group, all: boolean): Row[] =>
  CAR_FIELDS.filter((f) => f.group === group && f.name !== "wasPriceEur" && f.name !== "priceEur").flatMap((f): Row[] => {
    const v = shown(car, f.name);
    return v !== undefined ? [[f.label, v]] : all ? [[f.label, "Not set", NOT_SET]] : [];
  });

// A car's page (#223, direction B): the car at a glance on top (CarSummary: photo, price, status, the main step and More), then its parts
// read first, each with its own Edit that opens only that part in the house dialog (CarPart), as iOS Contacts does. No page-wide form, so
// no Save to look for. Two columns from 1280px: the car's parts on the left; photos, prep costs and the history check on the right. On a
// phone one column, the photos straight after the summary.
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ photos?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  // One read for the car and when it was written, so an edit never pairs an older car with a newer time (#15).
  const opened = await adminCarAt(id);
  const car = opened?.car;
  const at = opened?.at;
  if (!car) notFound();
  const [margins, canDelete] = await Promise.all([can("margins"), can("settings")]);
  const cost = margins ? { eur: (await costsStore.get(id))?.costEur } : undefined;
  // Prep, for staff who see margins: in both versions, since it is the dealer's own spend.
  const prep = margins ? <div id="prep" className="scroll-mt-24"><PrepPanel carId={car.id} lines={(await prepStore.get(id))?.lines ?? []} /></div> : null;
  // What happened to this car before: deposits, and sales undone (each keeps its record). Shown under the car, in both versions.
  const [sales, reservations] = await Promise.all([salesStore.list(), reservationsStore.list()]);
  const day = (d: string) => fmtDate(`${d}T12:00:00Z`);
  const held = heldFor(reservations, id);
  const past = [
    ...reservations.filter((r) => r.carId === id).map((r) => ({ on: r.paidOn, text: `Deposit of ${fmtEur(r.depositEur)} on ${day(r.paidOn)}: ${r.status === "held" ? `held until ${day(r.until)}` : r.status === "sold" ? "part of the sale" : r.status === "refunded" ? `ended, ${fmtEur(r.refundEur ?? 0)} refunded` : "ended, deposit kept"}` })),
    ...sales.filter((s) => s.carId === id && s.returnedOn).map((s) => ({ on: s.returnedOn!, text: `Sold for ${fmtEur(s.priceEur)} on ${day(s.soldOn)}, ${s.kind === "returned" ? `brought back ${day(s.returnedOn!)}${withinReturnWindow(s.soldOn, s.returnedOn!) ? ` (within ${RETURN_WINDOW_DAYS} days)` : ""}, ${fmtEur(s.refundEur ?? 0)} refunded${s.reason ? `: ${s.reason}` : ""}` : `fell through ${day(s.returnedOn!)}${s.reason ? `: ${s.reason}` : ""}`}` })),
  ].sort((a, b) => b.on.localeCompare(a.on));
  const history = past.length > 0 && (
    <Panel title="Deposits and undone sales">
      <ul className="flex flex-col gap-2 text-body">
        {past.map((p, i) => <li key={i}>{p.text}</li>)}
      </ul>
    </Panel>
  );
  const synced = (await stockSource()) === "donedeal";
  const [site, { rules }] = await Promise.all([listing(), dealerProfile()]);
  const sold = Boolean(car.soldAt);
  const sale = sales.find((s) => s.id === id);
  const carHistory = (await carHistoryStore.get(id))?.history;
  // The price drop suggested on old stock (#172), for owners and managers (the settings permission). In our version the Price part offers
  // it (Use it opens the price sheet with it); synced stock is changed on the listing site, so the summary says so.
  const drop = canDelete ? suggestedDrop(car, rules) : null;
  const summary = (
    <CarSummary car={car} sale={sale} held={Boolean(held)} history={carHistory} synced={synced} site={site} rules={rules} canDelete={canDelete}
      suggested={drop && synced ? `Suggested price ${fmtEur(drop.priceEur)}: change it on ${site.site}` : undefined} />
  );
  // The history check (#170): the car's own, and a recorded sale's trade-in's. Kept beside the car, so synced stock has it too.
  const checks = (
    <>
      {car.reg && <HistoryPanel reg={car.reg} history={carHistory} act={checkHistoryAction.bind(null, "car", id)} />}
      {sale?.tradeIn && <HistoryPanel title="Trade-in history" reg={sale.tradeIn.reg} history={sale.tradeIn.history} act={checkHistoryAction.bind(null, "sale", id)} />}
    </>
  );
  // The car's parts. Synced stock shows them with no Edit: the listing site has the car. Its cost is still the dealer's own (CostPanel).
  const part = { car, at, cost: synced ? undefined : cost, edit: !synced };
  // Details: what changes (mileage, NCT, owners, tax) as rows, the car's make-up as one line above them, so twelve boxes read at a glance.
  const MAKE_UP = ["fuel", "gearbox", "bodyType", "engineLitres", "colour", "doors", "seats", "co2GKm"];
  const unit: Record<string, (v: string) => string> = { engineLitres: (v) => `${v} litres`, doors: (v) => `${v} doors`, seats: (v) => `${v} seats`, co2GKm: (v) => `CO2 ${v} g/km` };
  const makeUp = MAKE_UP.flatMap((n) => { const v = shown(car, n); return v === undefined ? [] : [(unit[n] ?? String)(v)]; }).join(" · ");
  const details = rows(car, "Details", false).filter(([label]) => !CAR_FIELDS.some((f) => MAKE_UP.includes(f.name) && f.label === label));
  const battery = rows(car, "Battery and charging", false);
  const features = car.features?.length ?? 0;
  const parts = (
    <>
      {/* Margins links to the cost price (#cost), which is in this part. */}
      <CarPart title="Price" id={cost && !synced ? "cost" : "price"} group="Price" suggested={synced ? undefined : drop?.priceEur} {...part}>
        <Facts items={[
          ["Price", <>{priceLabel(car)}{isReduced(car) && <span className="block text-meta text-ok">was {fmtEur(car.wasPriceEur!)}</span>}</>, "tabular-nums"],
          ...rows(car, "Price", true),
          ...(cost && !synced ? [["Cost price", cost.eur === undefined ? "Not set" : fmtEur(cost.eur), cost.eur === undefined ? NOT_SET : "tabular-nums"] as Row] : []),
        ]} />
      </CarPart>
      <CarPart title="About the car" id="basics" group="Basics" {...part}>
        <Facts items={rows(car, "Basics", true)} />
      </CarPart>
      <CarPart title="Details" id="details" group="Details" {...part}>
        {makeUp && <p className="text-body">{makeUp}</p>}
        {details.length > 0 && <Facts items={details} />}
        {!makeUp && !details.length && <p className="text-body text-text-2">Nothing filled in yet.</p>}
      </CarPart>
      {PLUG_FUELS.includes(car.fuel!) && (
        <CarPart title="Battery and charging" id="battery" group="Battery and charging" {...part}>
          {battery.length ? <Facts items={battery} /> : <p className="text-body text-text-2">Nothing filled in yet.</p>}
        </CarPart>
      )}
      {/* Synced stock has its own Description panel: a better text is written here and pasted into the listing site (#225). */}
      {!synced && (
        <CarPart title="Description" id="description" group="Description and equipment" {...part}>
          {car.description ? <p className="line-clamp-4 whitespace-pre-line text-body [overflow-wrap:anywhere]">{car.description}</p> : <p className="text-body text-text-2">No description yet.</p>}
          <Facts items={[["Equipment", features ? plural(features, "item") : "None yet", features ? "" : NOT_SET]]} />
        </CarPart>
      )}
    </>
  );
  if (synced) {
    // When the stock was last read, as on the Stock list: the summary's Edit on the listing site says where the car is changed.
    const { lastOkAt } = await syncStatus();
    return (
      <>
        <PageHeader title={carName(car)} text={lastOkAt ? `Last updated ${fmtAgoOn(lastOkAt)}` : "Not updated yet"} back={{ href: "/stock", label: "Stock" }} />
        {summary}
        <Columns
          aside={
            <>
              {cost && (
                <div id="cost" className="scroll-mt-24">
                  <CostPanel title="Cost price" act={saveCostAction.bind(null, car.id)} label="Cost price (€)" hint="Leave empty to clear it" costEur={cost.eur} />
                </div>
              )}
              {prep}
              {checks}
              {history}
            </>
          }
        >
          {!sold && !car.takenDownAt && <SyncedDescription description={car.description ?? ""} request={{ task: "carDescription", fields: carFields(car) }} site={site.site} />}
          {parts}
        </Columns>
      </>
    );
  }
  return (
    <>
      <PageHeader title={carName(car)} back={{ href: "/stock", label: "Stock" }} />
      {sp.photos === "failed" && <Notice tone="warn">The car is saved, but its photos did not upload. Add them below.</Notice>}
      {summary}
      {/* On a phone the right column's wrapper is `contents`, so its parts take their own places in the one column: photos first. */}
      <div className="grid grid-cols-1 items-start gap-6 wider:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="order-2 flex min-w-0 flex-col gap-6 wider:order-1">{parts}</div>
        <div className="contents wider:order-2 wider:flex wider:min-w-0 wider:flex-col wider:gap-6">
          <div className="order-1 min-w-0">
            <CarPhotos carId={car.id} photos={car.photos} max={CAR_PHOTOS_MAX} />
          </div>
          <div className="order-3 flex min-w-0 flex-col gap-6 empty:hidden">
            {prep}
            {checks}
            {history}
          </div>
        </div>
      </div>
    </>
  );
}

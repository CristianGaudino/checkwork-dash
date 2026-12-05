"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { carFromForm } from "@/lib/admin/car-form";
import { logActivity } from "@/lib/admin/activity";
import { carEditSummary, costText } from "@/lib/admin/activity-text";
import { z } from "zod";
import { PREP_KINDS, type PrepLine } from "@/lib/admin/prep";
import { DEPOSIT_METHODS, costsStore, heldFor, leadsStore, postsStore, prepStore, reservationsStore, salesStore, undoSale } from "@/lib/admin/collections";
import { addMonths, dublinDay, fmtEur } from "@/lib/admin/format";
import { newId } from "@/lib/admin/ids";
import { blank, euros, fieldErrors, isoDay, type FormState } from "@/lib/admin/validation";
import { buyerFields, buyerOf } from "@/lib/admin/buyer";
import { askForReview } from "@/lib/admin/review-ask";
import { logReviewAsk } from "@/lib/log";
import { COVER_CHOICES, COVER_MONTHS } from "@/lib/admin/deposits";
import { carTitleOf } from "@/lib/admin/seed-data";
import { costError, parseCost } from "@/lib/admin/margins";
import { can } from "@/lib/permissions";
import { addCar, adminCar, adminCarAt, adminCars, freeCarId, removeCar, updateCar } from "@/lib/admin/stock-admin";
import { droppedPrice, listedOn } from "@/lib/admin/stock-admin-pure";
import { isAsked } from "@/lib/leads/journey";
import { tooLong } from "@/lib/leads/constants";
import { CAR_PHOTOS_MAX, CAR_PHOTO_MAX_BYTES, dropCarPhotos, storeCarPhoto } from "@/lib/admin/car-photos";
import { sniffImage } from "@/lib/leads/photos";
import { stockSource } from "@/lib/stock-source";
import { runSync } from "@/lib/donedeal/sync";
import { forSale, isSold, type Car } from "@/lib/stock/types";
import { listing } from "@/lib/stock-source";
import { requireStaff } from "@/lib/staff";
import { carHistoryStore } from "@/lib/history";
import { parseIrishReg } from "@/lib/reg";
import { alertNewIn, alertStaff } from "@/lib/whatsapp/alerts";
import { STALE_CAR, STALE_STATUS, changedSince } from "@/lib/admin/stale";
import { suggestedDrop } from "@/lib/admin/overview";
import { isOpenLead } from "@/lib/admin/follow-ups";
import { dealerProfile } from "@/lib/tenancy/current";
import type { CostState } from "@/app/aftersales/actions";

const carRef = (c: Car) => ({ kind: "car" as const, id: c.id, label: carTitleOf(c) });


// Stock synced from DoneDeal is edited on DoneDeal: every write here is refused, whatever the page showed.
const readOnly = async () => (await stockSource()) === "donedeal";


// `id` is null for a new car. A bad form comes back with a message per box; a good one saves and goes to the list, or, for a part edited on
// the car's page (`stay`, #223), stays there and says it saved.
export type CarFormState = { errors?: Record<string, string>; saved?: number } | undefined;
export async function saveCarAction(id: string | null, _prev: CarFormState, data: FormData): Promise<CarFormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (await readOnly()) return { errors: { make: `This stock comes from ${(await listing()).site}. Change it there.` } };
  const opened = id ? await adminCarAt(id) : undefined;
  if (id && !opened) return { errors: { make: "This car no longer exists" } };
  // `at`: when the car the form showed was last written. A car changed since (a price saved in another tab, a photo, Hide) is not saved
  // over: the form says so and keeps what was typed.
  if (opened && changedSince(data.get("at"), String(opened.at))) return { errors: { stale: STALE_CAR } };
  const existing = opened?.car;
  const result = carFromForm(data, id ?? (await freeCarId()), existing);
  if (!result.ok) return { errors: result.errors };
  // A new car can bring its photos (the edit page adds them one at a time, on their own).
  const photos = id ? [] : await newCarPhotos(data);
  if (!photos) return { errors: { photos: "A photo could not be added. Remove it and try again." } };
  // The cost belongs to staff with the margins permission: without it the box never came, and a forged one is ignored. A bad figure stops the
  // save, so the car is never saved with a cost the dealer did not mean.
  const cost = (await can("margins")) ? parseCost(String(data.get("costEur") ?? "")) : undefined;
  if (cost === "invalid") return { errors: { costEur: costError(String(data.get("costEur"))) } };
  const wasCost = cost === undefined || !id ? undefined : (await costsStore.get(id))?.costEur;
  // An edit lands only if the car is still as it was read above; a new car takes the id still free as it is written.
  const written = opened ? await updateCar(opened.car.id, (_, at) => (at === opened.at ? result.car : null)) : await addCar(result.car);
  if (!written) return { errors: { stale: STALE_CAR } };
  let car = written;
  // Stored under the id the car was given, then saved with it. If storing fails the car is already saved: say so on its page, where the
  // photos can be added, rather than an error that invites a second Save and a second copy of the car.
  let photosFailed = false;
  if (photos.length) {
    const stored = await Promise.allSettled(photos.map((p) => storeCarPhoto(car.id, p.bytes, p.width, p.height)));
    const ok = stored.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const saved = ok.length === photos.length && (await updateCar(car.id, (cur) => ({ ...cur, photos: ok })).then(Boolean, () => false));
    if (saved) car = { ...car, photos: ok };
    else {
      // None kept: the dealer adds them again on its page, so any stored now are removed rather than left behind unseen.
      photosFailed = true;
      await dropCarPhotos(ok).catch(() => undefined);
    }
  }
  // A corrected reg makes the kept history check another car's: it goes, so no page or NCT reminder uses it (#171).
  const plate = (r?: string) => (r && parseIrishReg(r)?.reg) || r; // the same plate typed with other spacing keeps its paid check
  if (existing && plate(existing.reg) !== plate(car.reg)) await carHistoryStore.remove(car.id);
  if (cost === null) await costsStore.remove(car.id);
  else if (cost !== undefined) await costsStore.put({ id: car.id, costEur: cost });
  await logActivity("stock", existing ? carEditSummary(existing, car) : "Added the car", carRef(car));
  if (!car.listing && (!existing || (existing.listing && !existing.listedAt))) await alertNewIn(car); // on the website for the first time
  const costChange = cost === undefined ? null : costText(wasCost, cost);
  if (costChange) await logActivity("stock", costChange, carRef(car));
  if (id && data.get("stay")) {
    revalidatePath(`/stock/${car.id}`);
    return { saved: Date.now() };
  }
  redirect(photosFailed ? `/stock/${car.id}?photos=failed` : `/stock?saved=${car.id}`);
}

// The cost is the dealer's own figure, never DoneDeal's, so it can be set on synced stock too. Margins permission only; a bad figure saves nothing.
// Saved in place: the page stays where it is and says so under the box.
export async function saveCostAction(id: string, _prev: CostState, data: FormData): Promise<CostState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await can("margins")) ? await adminCar(id) : undefined;
  if (!car) return { error: "Only staff who see margins can enter the cost" };
  const raw = String(data.get("costEur") ?? "");
  const cost = parseCost(raw);
  if (cost === "invalid") return { error: costError(raw) };
  const was = (await costsStore.get(id))?.costEur;
  if (cost === null) await costsStore.remove(id);
  else await costsStore.put({ id, costEur: cost });
  const change = costText(was, cost);
  if (change) await logActivity("stock", change, carRef(car));
  revalidatePath(`/stock/${id}`);
  return { saved: Date.now() };
}

// Back on sale is for a sold car with no sale recorded. One with a sale is undone on its own page (undoSaleAction), which keeps the record.
// Back on sale only: a car is marked sold through the sale form or the bulk action, which leave a car with a deposit held alone (#272).
export async function toggleSoldAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (await readOnly()) return;
  const car = await adminCar(id);
  if (!car?.soldAt || (await salesStore.get(id))) return;
  // Only if nobody put it back meanwhile.
  const done = await updateCar(id, ({ soldAt, ...rest }) => (soldAt ? rest : null));
  if (done) await logActivity("stock", "Put back on sale", carRef(car));
  redirect("/stock");
}

// On or off the website: publish a draft, hide a car, show it again. Anyone on the team (deleting is for managers). Our version only:
// DoneDeal stock is shown or hidden there. Undone from the toast by calling it again with the old state.
const LISTINGS = { live: "Put it on the website", hidden: "Hid it from the website", draft: "Made it a draft" } as const;
// `from`: the state the button showed ("live", "hidden", "draft"); a press from a page loaded before a colleague changed it is refused.
export async function setListingAction(id: string, to: string, from?: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!Object.hasOwn(LISTINGS, to) || (await readOnly())) return;
  const car = await adminCar(id);
  const listing = to === "live" ? undefined : (to as "hidden" | "draft");
  if (!car) return;
  if (changedSince(from, car.listing ?? "live")) return { error: STALE_STATUS };
  if (car.listing === listing) return;
  const done = await updateCar(id, (cur) => (cur.listing !== car.listing ? null : { ...cur, listing, listedAt: listedOn(cur, !listing, dublinDay()) }));
  if (!done) return { error: STALE_STATUS };
  await logActivity("stock", LISTINGS[to as keyof typeof LISTINGS], carRef(car));
  if (!listing && car.listing && !car.listedAt) await alertNewIn(car); // on the website for the first time (a draft, or an arrived order)
  revalidatePath("/stock");
}

// DoneDeal took the ad down and the dealer says it was not sold: it stays hidden, and stops asking. (Sold goes through the sale form.)
export async function withdrawnAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = await adminCar(id);
  if (!car?.takenDownAt) return;
  if (!(await updateCar(id, (cur) => (cur.takenDownAt ? { ...cur, takenDownAt: undefined } : null)))) return;
  await logActivity("stock", `Withdrawn: the ${(await listing()).site} ad came down and it did not sell`, carRef(car));
  revalidatePath("/stock");
}

// Deleting is for owners and managers (the settings permission, as for a forced sync): it cannot be undone. Everyone else marks it sold.
// Not while a deposit is held on it: the reservation is ended first, so the money is accounted for. Its sale, if any, stays for the books.
export async function deleteCarAction(id: string) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if ((await readOnly()) || !(await can("settings")) || heldFor(await reservationsStore.list(), id)) return;
  const car = await adminCar(id);
  await removeCar(id, car);
  await carHistoryStore.remove(id);
  if (!(await salesStore.get(id))) {
    await costsStore.remove(id); // the cost and the prep go with the car, unless it was sold: they stay with the sale for the reports
    await prepStore.remove(id);
  }
  if (car) await logActivity("stock", "Deleted the car", carRef(car));
  redirect("/stock?deleted=1");
}

// Several cars at once (#104): drop the price, mark sold, or delete, each car recorded in Activity as if done on its own. The same rules
// as one car: our version only, deleting for owners and managers, and a car with a deposit held is neither sold nor deleted here (its
// deposit is ended first). Sold cars take no price drop. Returns how many changed and how many were left as they were.
const bulk = z.object({
  ids: z.array(z.string().regex(/^\d{1,12}$/)).min(1).max(500),
  op: z.enum(["price", "sold", "delete"]),
  amount: z.coerce.number().int().optional(),
  unit: z.enum(["eur", "pct"]).optional(),
});
export type BulkResult = { changed: number; skipped: number } | { error: string };
export async function bulkStockAction(data: FormData): Promise<BulkResult> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const parsed = bulk.safeParse({ ids: [...new Set(data.getAll("ids"))], op: data.get("op"), amount: data.get("amount") || undefined, unit: data.get("unit") || undefined });
  if (!parsed.success || (await readOnly())) return { error: "Nothing was changed. Try again." };
  const { ids, op, amount, unit } = parsed.data;
  if (op === "delete" && !(await can("settings"))) return { error: "Only owners and managers can delete cars." };
  if (op === "price" && !droppedPrice({ priceEur: 1_000_000 }, amount ?? 0, unit ?? "eur")) return { error: "Enter the drop in whole euros, or a percentage up to 50." };
  const [cars, deposits, sales] = await Promise.all([adminCars(), reservationsStore.list(), salesStore.list()]);
  const soldIds = new Set(sales.map((s) => s.id));
  const byId = new Map(cars.map((c) => [c.id, c]));
  let changed = 0;
  for (const id of ids) {
    const car = byId.get(id);
    if (!car) continue;
    if (op === "price") {
      let before = car;
      const next = await updateCar(id, (cur) => {
        before = cur;
        const p = isSold(cur) ? null : droppedPrice(cur, amount!, unit!);
        return p && { ...cur, ...p };
      });
      if (!next) continue;
      await logActivity("stock", carEditSummary(before, next), carRef(car));
    } else if (op === "sold") {
      if (heldFor(deposits, id) || !(await updateCar(id, (cur) => (isSold(cur) ? null : { ...cur, soldAt: dublinDay() })))) continue;
      await logActivity("stock", "Marked sold", carRef(car));
    } else {
      if (heldFor(deposits, id)) continue;
      await removeCar(id, car);
      await carHistoryStore.remove(id);
      if (!soldIds.has(id)) {
        await costsStore.remove(id);
        await prepStore.remove(id);
      }
      await logActivity("stock", "Deleted the car", carRef(car));
    }
    changed++;
  }
  revalidatePath("/stock");
  return { changed, skipped: ids.length - changed };
}

// The price drop suggested on old stock (suggestedDrop, as the WhatsApp alert offers), applied from Stock or the car's page, with Undo.
// Owners and managers only (the settings permission), our version only. `from`: the price the button showed; a price changed since is
// refused, so the drop is never taken twice.
const DROP_REFUSED = "Only owners and managers can apply a suggested price.";
export async function dropPriceAction(id: string, from: number) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (await readOnly()) return { error: `Change the price on ${(await listing()).site}.` };
  if (!(await can("settings"))) return { error: DROP_REFUSED };
  const { rules } = await dealerProfile();
  let before: Car | undefined;
  const next = await updateCar(id, (cur) => {
    before = cur;
    const drop = cur.priceEur === from ? suggestedDrop(cur, rules) : null;
    return drop && { ...cur, ...drop };
  });
  if (!before || !next) return { error: STALE_STATUS };
  await logActivity("stock", carEditSummary(before, next), carRef(next));
  revalidatePath("/stock");
}
// Undo: the price and earlier price as they were, while the car still has the dropped price. Only ever back up, never below it.
export async function undoDropAction(id: string, priceEur: number, wasPriceEur: number, dropped: number) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if ((await readOnly()) || !(await can("settings"))) return { error: DROP_REFUSED };
  if (![priceEur, wasPriceEur, dropped].every((n) => Number.isInteger(n) && n >= 0) || priceEur <= dropped) return { error: STALE_STATUS };
  let before: Car | undefined;
  const next = await updateCar(id, (cur) => {
    before = cur;
    return cur.priceEur === dropped && !isSold(cur) ? { ...cur, priceEur, wasPriceEur: wasPriceEur || undefined } : null;
  });
  if (!before || !next) return { error: STALE_STATUS };
  await logActivity("stock", carEditSummary(before, next), carRef(next));
  revalidatePath("/stock");
}

// A car's photos (#21), our version only. The browser has already shrunk each one to a JPEG (CarPhotos); the bytes are checked again here.
// One photo per call, so a slow phone connection loses at most one. The first photo is the one on the card and at the top of the page.
const photoSize = z.coerce.number().int().min(1).max(4000);
// One photo as sent, checked: a JPEG within the size limit, with its width and height. null for anything else.
async function checkedPhoto(file: FormDataEntryValue | null, width: unknown, height: unknown) {
  const size = z.object({ width: photoSize, height: photoSize }).safeParse({ width, height });
  if (!(file instanceof Blob) || file.size > CAR_PHOTO_MAX_BYTES || !size.success) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  return sniffImage(bytes)?.ext === "jpg" ? { bytes, ...size.data } : null;
}

// The photos picked on Add a car (CarForm), sent with the form: "photo", "photoWidth" and "photoHeight", once per photo, in order.
// All checked before the car is saved, so a bad one stops the save and nothing is half added. null when one is wrong.
async function newCarPhotos(data: FormData) {
  const [files, widths, heights] = [data.getAll("photo"), data.getAll("photoWidth"), data.getAll("photoHeight")];
  if (files.length > CAR_PHOTOS_MAX) return null;
  const photos = await Promise.all(files.map((f, i) => checkedPhoto(f, widths[i], heights[i])));
  return photos.every((p) => p !== null) ? photos : null;
}

export async function addCarPhotoAction(carId: string, data: FormData): Promise<{ error?: string }> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await readOnly()) ? undefined : await adminCar(carId);
  if (!car) return { error: "This car can no longer be changed here." };
  if (car.photos.length >= CAR_PHOTOS_MAX) return { error: `A car can have ${CAR_PHOTOS_MAX} photos.` };
  const checked = await checkedPhoto(data.get("photo"), data.get("width"), data.get("height"));
  if (!checked) return { error: "That photo could not be added. Try another." };
  const photo = await storeCarPhoto(car.id, checked.bytes, checked.width, checked.height);
  // Added to the car as it is now. Deleted meanwhile, or full since: the stored photo goes again rather than sit unseen.
  // A clash that throws is treated like a refusal, so the stored photo never stays behind unseen.
  if (!(await updateCar(carId, (cur) => (cur.photos.length >= CAR_PHOTOS_MAX ? null : { ...cur, photos: [...cur.photos, photo] })).catch(() => undefined))) {
    await dropCarPhotos([photo]).catch(() => undefined);
    return { error: "This car can no longer be changed here." };
  }
  await logActivity("stock", "Added a photo", carRef(car));
  revalidatePath(`/stock/${carId}`);
  return {};
}

// `to`: "first" makes it the main photo, "remove" takes it off the car (and out of storage).
export async function carPhotoAction(carId: string, src: string, to: "first" | "remove") {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await readOnly()) ? undefined : await adminCar(carId);
  const photo = car?.photos.find((p) => p.src === src);
  if (!car || !photo || !["first", "remove"].includes(to)) return;
  const done = await updateCar(carId, (cur) => {
    const now = cur.photos.find((p) => p.src === src);
    const rest = cur.photos.filter((p) => p !== now);
    return now ? { ...cur, photos: to === "first" ? [now, ...rest] : rest } : null;
  });
  if (!done) return;
  if (to === "remove") await dropCarPhotos([photo]);
  await logActivity("stock", to === "first" ? "Changed the main photo" : "Removed a photo", carRef(car));
  revalidatePath(`/stock/${carId}`);
}

// A photo cropped or turned in the photo editor (#125): the edited JPEG takes the old one's place in the list, so the main photo stays main,
// and the old file goes once the car no longer has it. Not add then remove: that moves it to the end, and a full car would refuse the add.
export async function replaceCarPhotoAction(carId: string, src: string, data: FormData): Promise<{ error?: string }> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await readOnly()) ? undefined : await adminCar(carId);
  const old = car?.photos.find((p) => p.src === src);
  if (!car || !old) return { error: "This photo can no longer be changed here." };
  const checked = await checkedPhoto(data.get("photo"), data.get("width"), data.get("height"));
  if (!checked) return { error: "That photo could not be saved. Try again." };
  const photo = await storeCarPhoto(car.id, checked.bytes, checked.width, checked.height);
  const swap = (cur: typeof car) => (cur.photos.some((p) => p.src === src) ? { ...cur, photos: cur.photos.map((p) => (p.src === src ? photo : p)) } : null);
  if (!(await updateCar(carId, swap).catch(() => undefined))) {
    await dropCarPhotos([photo]).catch(() => undefined);
    return { error: "This photo can no longer be changed here." };
  }
  // a post may use the car's photo directly (marketing/actions.ts okPhoto): keep the file while one does, as deleteMediaAction does
  if (!(await postsStore.list()).some((p) => p.photos?.includes(old.src))) await dropCarPhotos([old]).catch(() => undefined);
  await logActivity("stock", "Edited a photo", carRef(car));
  revalidatePath(`/stock/${carId}`);
  return {};
}

// Sync now, for stock from DoneDeal. `force` applies a sync that was held because DoneDeal's answer looked wrong: owners and managers only,
// since it can take many cars off the site at once. The sync records its own changes in the activity history.
export async function syncNowAction(force: boolean) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await readOnly())) return;
  await runSync({ force: force && (await can("settings")) });
  redirect(`/stock?synced=1`);
}

// Cover is the included months or more (extended cover bought); a trade-in is a reg with its allowance, both or neither.
const sale = z.object({
  priceEur: euros(10_000_000),
  soldOn: isoDay("Choose the day it sold"),
  coverMonths: z.preprocess(blank, z.coerce.number().refine((n) => (COVER_CHOICES as readonly number[]).includes(n), "Choose the cover").optional()),
  tradeReg: z.preprocess(blank, z.string().trim().toUpperCase().max(12, tooLong(12)).optional()),
  tradeEur: z.preprocess(blank, euros(1_000_000).optional()),
  leadId: z.string().max(60).optional(),
  nctDue: z.preprocess(blank, isoDay("Choose the day the NCT is due").optional()),
  serviceDue: z.preprocess(blank, isoDay("Choose the day the service is due").optional()),
  ...buyerFields,
});

// What the car sold for, when, by whom and to whom. The buyer is a customer already on file, or a new one made here. In our version this
// is Mark sold, so the car is marked sold on the sale's day. In the DoneDeal version the car is sold there; the sale is only recorded, and a
// car hidden because its ad came down is marked sold here (the dealer's answer), so its page shows it as sold for a while.
export async function recordSaleAction(carId: string, _prev: FormState, data: FormData): Promise<FormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = await adminCar(carId);
  if (!car) return { errors: { priceEur: "This car no longer exists" } };
  // Changing a sale already recorded rewrites the figures: owners and managers only, as undoing one is.
  if ((await salesStore.get(car.id)) && !(await can("settings"))) return { errors: { priceEur: "Only owners and managers can change a sale" } };
  const r = sale.safeParse(Object.fromEntries(data));
  if (!r.success) return { errors: fieldErrors(r.error) };
  const d = r.data;
  const today = dublinDay();
  if (d.soldOn > today) return { errors: { soldOn: "Choose a day that has passed or today" } };
  if (Boolean(d.tradeReg) !== Boolean(d.tradeEur)) return { errors: d.tradeReg ? { tradeEur: "Enter the allowance for the trade-in" } : { tradeReg: "Enter the trade-in's registration" } };
  // A deposit on the car is part of this sale: the reservation ends as sold, and the sale says how much was paid up front. Only the buyer
  // who paid it: a sale to someone else waits until the deposit is refunded or kept (#272).
  const held = heldFor(await reservationsStore.list(), car.id);
  if (held?.customerId && d.customerId !== held.customerId) return { errors: { customerId: "Someone else paid a deposit on this car. End the reservation first." } };
  const who = await buyerOf(d, "Sale");
  if ("errors" in who) return who;
  const was = await salesStore.get(car.id);
  // Only if it is still held: ended at the same moment, its money went back or was kept, and is not part of the sale.
  const took = held && (await reservationsStore.update(held.id, (x) => (x.status === "held" ? { ...x, status: "sold", endedOn: d.soldOn } : x)));
  const depositEur = (took?.status === "sold" ? took.depositEur : undefined) ?? was?.depositEur;
  // The lead it came from (one on this car, still open or already won) is marked won with it.
  const lead = d.leadId ? await leadsStore.get(d.leadId) : undefined;
  const leadId = lead && isAsked(lead.carSlug, car.id) && lead.status !== "lost" && lead.status !== "spam" ? lead.id : undefined; // spam is no buyer (#56)
  // Reopen sends it back to the step it was on (statusBefore), as Close lead does; a closed lead already holds that step.
  if (lead && leadId && lead.status !== "won") {
    await leadsStore.update(lead.id, (l) => ({ ...l, status: "won", followUpOn: undefined, followUpAt: undefined, closedReason: undefined, statusBefore: isOpenLead(l) ? l.status : l.statusBefore, notes: [...l.notes, { at: Date.now(), text: "Bought the car." }] }));
    await logActivity("leads", "Marked the lead won, with the sale", { kind: "lead", id: lead.id });
  }
  await salesStore.put({
    id: car.id,
    carTitle: carTitleOf(car),
    priceEur: d.priceEur,
    soldOn: d.soldOn,
    ...who,
    ...(depositEur && { depositEur }),
    ...(d.coverMonths && d.coverMonths !== COVER_MONTHS && { coverMonths: d.coverMonths }),
    // The trade-in's history check is kept; the panel shows it only while it is for the same plate.
    ...(d.tradeReg && d.tradeEur && { tradeIn: { reg: d.tradeReg, allowanceEur: d.tradeEur, ...(was?.tradeIn?.history && { history: was.tradeIn.history }) } }),
    ...(leadId && { leadId }),
    ...(was?.reviewAskedOn && { reviewAskedOn: was.reviewAskedOn }), // asked once per sale, whatever is changed later
    ...(d.nctDue && { nctDue: d.nctDue }),
    ...(d.serviceDue && { serviceDue: d.serviceDue }),
    ...(was?.reminders && { reminders: was.reminders }), // one per due date ever, whatever is changed later
    createdAt: was?.createdAt ?? Date.now(),
  });
  const markSold =
    !isSold(car) &&
    (!(await readOnly()) || Boolean(car.takenDownAt)) &&
    Boolean(await updateCar(car.id, (cur) => (isSold(cur) ? null : { ...cur, soldAt: d.soldOn, reserved: undefined, ...(cur.takenDownAt && { takenDownAt: undefined, listing: undefined }) })));
  // A sale moved to another day moves the day the car was marked sold with it, so it counts in one month only (#272). Only a day the sale set.
  if (was && was.soldOn !== d.soldOn && car.soldAt === was.soldOn) await updateCar(car.id, (cur) => (cur.soldAt === was.soldOn ? { ...cur, soldAt: d.soldOn } : null));
  await logActivity("stock", `${was ? "Changed the sale to" : "Recorded the sale for"} ${fmtEur(d.priceEur)}${markSold ? " and marked it sold" : ""}`, carRef(car));
  // The review ask is on a new sale only (Change the sale has no tick). Best effort: the sale is saved whatever happens to the message, and
  // a failure is logged (the car's id only) and told to staff on the next page, as is an ask that could not go to anyone ("none").
  const review = !was && data.get("askReview") === "on" ? await askForReview(car.id).then((via) => (via ? "" : "none"), () => (logReviewAsk({ carId: car.id, outcome: "review-ask-failed" }), "failed")) : "";
  redirect(`/stock?view=sold&sale=${car.id}${review && `&review=${review}`}`);
}

// A deposit: the car is reserved, on the website as Reserved, until the day agreed. Anyone on the team. Our version only.
const deposit = z.object({
  depositEur: euros(1_000_000),
  method: z.enum(DEPOSIT_METHODS, { message: "Choose how it was paid" }),
  paidOn: isoDay("Choose the day it was paid"),
  until: isoDay("Choose the last day it is held"),
  ...buyerFields,
});
// shortcut: two people taking a deposit on one car in the same second could both pass the for-sale check; only the first can then be
// ended. Fine for one dealer's team; check again inside a transaction if it ever shows up.
export async function reserveAction(carId: string, _prev: FormState, data: FormData): Promise<FormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await readOnly()) ? undefined : await adminCar(carId);
  if (!car || !forSale(car)) return { errors: { depositEur: "This car is not for sale" } };
  const r = deposit.safeParse(Object.fromEntries(data));
  if (!r.success) return { errors: fieldErrors(r.error) };
  const d = r.data;
  const today = dublinDay();
  if (car.priceEur && d.depositEur > car.priceEur) return { errors: { depositEur: "A deposit cannot be more than the price" } };
  if (d.paidOn > today) return { errors: { paidOn: "Choose a day that has passed or today" } };
  if (d.until < today || d.until > addMonths(today, 3)) return { errors: { until: "Choose a day in the next three months" } };
  const who = await buyerOf(d, "Deposit");
  if ("errors" in who) return who;
  const resId = newId("res");
  await reservationsStore.put({ id: resId, carId: car.id, carTitle: carTitleOf(car), ...who, depositEur: d.depositEur, method: d.method, paidOn: d.paidOn, until: d.until, status: "held", createdAt: Date.now() });
  await updateCar(car.id, (cur) => ({ ...cur, reserved: true }));
  await logActivity("stock", `Took a deposit of ${fmtEur(d.depositEur)}, reserved until ${d.until}`, carRef(car));
  await alertStaff("deposit", { car: carTitleOf(car), eur: d.depositEur }, { ref: resId }); // WhatsApp, to whoever has it on
  redirect(`/stock?view=reserved&reserved=${car.id}`);
}

// Ending a reservation that did not become a sale: the deposit refunded (all or part) or kept, under the dealer's terms. Money going
// back, so owners and managers only (the settings permission). The car goes back on sale.
const ending = z.discriminatedUnion("outcome", [z.object({ outcome: z.literal("refunded"), refundEur: euros(1_000_000) }), z.object({ outcome: z.literal("kept") })], { message: "Choose what happened to the deposit" });
export async function endReservationAction(carId: string, _prev: FormState, data: FormData): Promise<FormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await can("settings"))) return { errors: { outcome: "Only owners and managers can end a reservation" } };
  const held = heldFor(await reservationsStore.list(), carId);
  if (!held) return { errors: { outcome: "This car has no deposit on it" } };
  const r = ending.safeParse(Object.fromEntries(data));
  if (!r.success) return { errors: fieldErrors(r.error) };
  if (r.data.outcome === "refunded" && r.data.refundEur > held.depositEur) return { errors: { refundEur: `The deposit was ${fmtEur(held.depositEur)}` } };
  const refundEur = r.data.outcome === "refunded" ? r.data.refundEur : undefined;
  // Only if it is still held: a sale recorded at the same moment took the deposit.
  let ended = false;
  await reservationsStore.update(held.id, (x) => ((ended = x.status === "held") ? { ...x, status: r.data.outcome, endedOn: dublinDay(), ...(refundEur && { refundEur }) } : x));
  if (!ended) return { errors: { outcome: "This car has no deposit on it" } };
  const car = await updateCar(carId, (cur) => (cur.reserved ? { ...cur, reserved: undefined } : null)) ?? (await adminCar(carId));
  await logActivity("stock", refundEur ? `Ended the reservation and refunded ${fmtEur(refundEur)}` : `Ended the reservation and kept the deposit of ${fmtEur(held.depositEur)}`, car ? carRef(car) : { kind: "car", id: carId, label: held.carTitle });
  redirect("/stock");
}

// Undoing a sale, keeping its record: it fell through before the buyer took the car (cancelled), or the buyer brought the car back
// (returned, with what was refunded and why). Owners and managers only. In our version a returned car comes back hidden, to be looked
// over before it goes on the website again; a cancelled one goes straight back on sale. With DoneDeal stock only the record changes.
const undoing = z.object({
  kind: z.enum(["cancelled", "returned"], { message: "Choose what happened" }),
  returnedOn: isoDay("Choose the day"),
  refundEur: z.preprocess(blank, euros(10_000_000, 0).optional()),
  reason: z.string().trim().max(300, tooLong(300)).optional(),
});
export async function undoSaleAction(carId: string, _prev: FormState, data: FormData): Promise<FormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  if (!(await can("settings"))) return { errors: { kind: "Only owners and managers can undo a sale" } };
  const was = await salesStore.get(carId);
  if (!was) return { errors: { kind: "This car has no sale recorded" } };
  const r = undoing.safeParse(Object.fromEntries(data));
  if (!r.success) return { errors: fieldErrors(r.error) };
  const d = r.data;
  if (d.returnedOn > dublinDay() || d.returnedOn < was.soldOn) return { errors: { returnedOn: "Choose a day from the sale to today" } };
  if (d.refundEur !== undefined && d.refundEur > was.priceEur) return { errors: { refundEur: `It sold for ${fmtEur(was.priceEur)}` } };
  if (d.kind === "returned" && d.refundEur === undefined) return { errors: { refundEur: "Enter what was refunded, 0 if nothing" } };
  if (d.kind === "returned" && !d.reason) return { errors: { reason: "Say why it came back" } };
  await undoSale(was, { returnedOn: d.returnedOn, kind: d.kind, ...(d.refundEur !== undefined && { refundEur: d.refundEur }), ...(d.reason && { reason: d.reason }) });
  const car = (await readOnly()) ? undefined : await updateCar(carId, (cur) => ({ ...cur, soldAt: undefined, ...(d.kind === "returned" && { listing: "hidden" as const }) }));
  const ref = car ? carRef(car) : { kind: "car" as const, id: carId, label: was.carTitle };
  await logActivity("stock", d.kind === "returned" ? `Took the car back and refunded ${fmtEur(d.refundEur ?? 0)}` : "Cancelled the sale", ref);
  redirect(`/stock?view=${car && d.kind === "returned" ? "hidden" : "for-sale"}&undone=${carId}`);
}

// Prep costs: one line at a time, from the fixed list of kinds, margins permission only. Both versions: prep is the dealer's own spend.
const prepLine = z.object({
  kind: z.enum(PREP_KINDS, { message: "Choose what it was for" }),
  eur: euros(100_000),
  note: z.string().trim().max(80, tooLong(80)).optional(),
});
export type PrepFormState = { errors?: Record<string, string>; saved?: number } | undefined;
// `at` null adds a line; otherwise it changes that line (its kind, amount and note), which keeps its `at`.
export async function savePrepAction(carId: string, at: number | null, _prev: PrepFormState, data: FormData): Promise<PrepFormState> {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await can("margins")) ? await adminCar(carId) : undefined;
  if (!car) return { errors: { kind: "Only staff who see margins can add prep costs" } };
  const r = prepLine.safeParse(Object.fromEntries(data));
  if (!r.success) return { errors: fieldErrors(r.error) };
  const line = { kind: r.data.kind, eur: r.data.eur, ...(r.data.note && { note: r.data.note }), at: at ?? Date.now() };
  // On the lines as they are now, so a line a colleague adds at the same moment is kept.
  let was: PrepLine | undefined;
  await prepStore.update(carId, (prep) => {
    was = at === null ? undefined : prep.lines.find((l) => l.at === at);
    return at === null ? { ...prep, lines: [...prep.lines, line] } : { ...prep, lines: prep.lines.map((l) => (l === was ? line : l)) };
  }, { id: carId, lines: [] });
  if (at !== null && !was) return { errors: { kind: "This cost was removed. Close this and add it again." } };
  await logActivity("stock", was ? `Changed a prep cost: ${was.kind}, ${fmtEur(was.eur)} to ${line.kind}, ${fmtEur(line.eur)}` : `Added a prep cost: ${line.kind}, ${fmtEur(line.eur)}`, carRef(car));
  revalidatePath(`/stock/${carId}`);
  return { saved: Date.now() }; // a new value each time, so the dialog closes after every save
}

// `at` names the line: two lines can share a kind and an amount, never the moment they were added.
export async function removePrepAction(carId: string, at: number) {
  await requireStaff(); // a server action can be posted to any page: only staff Access let in (src/lib/staff.ts)
  const car = (await can("margins")) ? await adminCar(carId) : undefined;
  let line: PrepLine | undefined;
  if (car) await prepStore.update(carId, (prep) => ((line = prep.lines.find((l) => l.at === at)) ? { ...prep, lines: prep.lines.filter((l) => l !== line) } : prep));
  if (!car || !line) return;
  await logActivity("stock", `Removed a prep cost: ${line.kind}, ${fmtEur(line.eur)}`, carRef(car));
  revalidatePath(`/stock/${carId}`);
}

import Link from "next/link";
import { adminButton, adminButtonQuiet, rowButton, rowDanger } from "@/components/admin/kit";
import { CarFlags, ListingButton, PostToSocial, ViewOnSite, daysInStock, isOld } from "@/components/admin/CarActions";
import { CarThumb } from "@/components/admin/CarThumb";
import { ActButton } from "@/components/admin/ActButton";
import { RowMenu } from "@/components/admin/RowMenu";
import { card, NEW_TAB } from "@/components/ui";
import { CheckIcon, MoreIcon, PencilIcon, ReceiptIcon, TagIcon, TrashIcon } from "@/components/stock/icons";
import { deleteCarAction } from "../actions";
import { listingHref } from "@/lib/stock-source-rules";
import { fmtDate, fmtEur, fmtNum, plural, dublinDay } from "@/lib/admin/format";
import { reminderFacts } from "@/lib/admin/reminders";
import { carName, priceLabel } from "@/lib/stock/format";
import { forSale, isReduced, onPublicSite, type Car } from "@/lib/stock/types";
import type { Sale } from "@/lib/admin/collections";
import type { DealerRules } from "@/lib/tenancy/profile";
import type { VehicleHistory } from "@/lib/history-rules";

const day = (d: string) => fmtDate(`${d}T12:00:00Z`);

// The car at a glance, the first block on its page (#223): the main photo, the price, its status and days in stock, the one main step
// (Mark sold; Add sale details for a sold car with none; for synced stock Edit on the listing site, or It sold once the ad is down), and More,
// one menu with everything quieter: reserve, post, view on the website, hide or show, change or undo the sale, delete.
// `canDelete`: owners and managers (the settings permission), as deleteCarAction and the sale's pages check again on the server.
export function CarSummary({ car, sale, held, history, synced, site, rules, canDelete, suggested }: {
  car: Car;
  sale?: Sale;
  held: boolean;
  history?: VehicleHistory;
  synced: boolean;
  site: { site: string; url: string };
  rules: DealerRules;
  canDelete: boolean;
  suggested?: string; // a line about the suggested price, where the page has no price box to offer it in (synced stock)
}) {
  const id = car.id;
  const sold = Boolean(car.soldAt);
  const onListing = <span className="sr-only"> (opens in a new tab)</span>;
  const wide = "max-sm:flex-1";
  const thumb = "aspect-[4/3] w-32 shrink-0 overflow-hidden rounded-control bg-photo-bg sm:w-44";
  const main = sold && !sale ? (
    <Link href={`/stock/${id}/sale`} className={`${adminButton} ${wide}`}><ReceiptIcon className="size-4 shrink-0" />Add sale details</Link>
  ) : synced && car.takenDownAt && !sold ? (
    // The ad came down on the listing site: the question is whether it sold (It did not sell is on the stock list, with the other taken-down ads).
    <Link href={`/stock/${id}/sale`} className={`${adminButton} ${wide}`}><ReceiptIcon className="size-4 shrink-0" />It sold</Link>
  ) : synced && !car.takenDownAt && !sold ? (
    <a href={listingHref(car, site.url)} {...NEW_TAB} className={`${adminButton} ${wide}`}><PencilIcon className="size-4 shrink-0" />Edit on {site.site}{onListing}</a>
  ) : !sold ? (
    <Link href={`/stock/${id}/sale`} className={`${adminButton} ${wide}`}><CheckIcon className="size-4 shrink-0" />Mark sold</Link>
  ) : undefined;
  const more = [
    !synced && !sold && (held || forSale(car)) && <Link key="reserve" href={`/stock/${id}/reserve`} className={rowButton}><TagIcon className="size-4 shrink-0" />{held ? "See the deposit" : "Reserve"}</Link>,
    <PostToSocial key="post" car={car} className={rowButton} />,
    <ViewOnSite key="view" car={car} className={rowButton} />,
    // A sold car too, while it is still on the site as Sold; one sold long ago is off it already.
    !synced && (!sold || onPublicSite({ soldAt: car.soldAt }, rules.soldVisibleDays)) && <ListingButton key="listing" car={car} className={rowButton} />,
    synced && sold && !sale && !car.takenDownAt && <a key="dd" href={listingHref(car, site.url)} {...NEW_TAB} className={rowButton}><PencilIcon className="size-4 shrink-0" />Edit on {site.site}{onListing}</a>,
    sold && sale && canDelete && <Link key="change" href={`/stock/${id}/sale`} className={rowButton}><ReceiptIcon className="size-4 shrink-0" />Change the sale</Link>,
    sold && sale && canDelete && <Link key="undo" href={`/stock/${id}/undo-sale`} className={rowButton}>Undo sale</Link>,
    // Last, apart: marking a car sold is nearly always what is wanted. A held deposit is ended first, so the money is accounted for.
    !synced && canDelete && (held ? (
      <Link key="delete" href={`/stock/${id}/reserve`} className={rowButton}>End the deposit to delete</Link>
    ) : (
      <ActButton key="delete" act={deleteCarAction.bind(null, id)} confirm={{ title: `Delete ${carName(car)}?`, text: "It leaves the website at once and its link stops working. Its cost and prep go with it. This cannot be undone.", yes: "Delete" }} label={`Delete car: ${carName(car)}`} className={rowDanger}>
        <TrashIcon className="size-4 shrink-0" />
        Delete car
      </ActButton>
    )),
  ].filter(Boolean);
  // The reg is drawn apart, never split at a dash. The days in stock are left out while the In stock badge says them.
  const facts = [
    car.listedAt && !sold ? (isOld(car, rules.oldStockDays) ? undefined : daysInStock(car.listedAt) === "Today" ? "Added today" : `${daysInStock(car.listedAt)} in stock`) : sale ? `Sold for ${fmtEur(sale.priceEur)} on ${day(sale.soldOn)}` : sold ? `Sold ${day(car.soldAt!)}` : undefined,
    sale?.reviewAskedOn ? `Asked for a review ${day(sale.reviewAskedOn)}` : undefined,
    ...(sale ? reminderFacts(sale, { reg: car.reg, history }, rules.serviceMonths, dublinDay()) : []), // the buyer's NCT and service (#171)
    car.mileageKm !== undefined ? `${fmtNum(car.mileageKm)} km` : undefined,
    plural(car.photos.length, "photo"),
  ].filter(Boolean).join(" · ");
  return (
    <section aria-label="This car" className={`${card} flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:p-5`}>
      <div className="flex min-w-0 flex-1 flex-wrap items-start gap-4">
        {/* Our version goes to the photos on this page; synced stock has none here (the listing site has them). */}
        {synced ? (
          <div className={thumb}><CarThumb src={car.photos[0]?.src} /></div>
        ) : (
          <a href="#photos" aria-label="Photos" className={thumb}><CarThumb src={car.photos[0]?.src} /></a>
        )}
        <div className="flex min-w-[min(9rem,100%)] flex-1 flex-col gap-1.5">
          <p className="font-display text-title font-semibold tabular-nums">
            {priceLabel(car)}
            {isReduced(car) && <span className="block text-meta font-normal text-ok">was {fmtEur(car.wasPriceEur!)}</span>}
          </p>
          <CarFlags car={car} />
          <p className="text-meta text-text-2">
            {car.reg && <span className="whitespace-nowrap">{car.reg}</span>}
            {car.reg && facts && " · "}
            {facts}
          </p>
          {suggested && <p className="text-meta text-text-2">{suggested}</p>}
        </div>
      </div>
      {(main || more.length > 0) && (
        <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
          {main}
          {more.length > 0 && (
            <RowMenu label="More actions" triggerClassName={`${adminButtonQuiet} ${main ? "" : "max-sm:flex-1"}`} trigger={<><MoreIcon className="size-4 shrink-0" />More</>}>
              {more}
            </RowMenu>
          )}
        </div>
      )}
    </section>
  );
}

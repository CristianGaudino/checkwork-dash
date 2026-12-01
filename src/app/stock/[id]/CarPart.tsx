"use client";

import { useState } from "react";
import { CarForm } from "@/components/admin/CarForm";
import { Dialog } from "@/components/admin/Dialog";
import { Panel, rowButton } from "@/components/admin/kit";
import { showToast } from "@/components/toast";
import { PencilIcon } from "@/components/stock/icons";
import { fmtEur } from "@/lib/admin/format";
import type { FIELD_GROUPS } from "@/lib/admin/car-fields";
import type { Car } from "@/lib/stock/types";

// One part of a car's page (#223, direction B), read first: its rows (`children`, drawn on the server) and Edit, which opens only this
// part's boxes in the house dialog. Save saves the whole car (the other boxes go with it unchanged) and closes it with Saved in the toast.
// `edit` is left out for synced stock, which is changed on the listing site. `suggested`: the suggested price for old stock (Price only):
// Use it opens the sheet with that price in the box.
export function CarPart({ title, id, group, car, at, cost, suggested, edit = true, children }: {
  title: string;
  id: string;
  group: (typeof FIELD_GROUPS)[number];
  car: Car;
  at?: number;
  cost?: { eur?: number };
  suggested?: number;
  edit?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState<number>();
  const start = (p?: number) => (setPrice(p), setOpen(true));
  return (
    <div id={id} className="scroll-mt-24">
      <Panel
        title={title}
        action={edit && (
          <button type="button" onClick={() => start()} className={rowButton}>
            <PencilIcon aria-hidden="true" className="size-4 shrink-0" />
            Edit<span className="sr-only"> {title.toLowerCase()}</span>
          </button>
        )}
      >
        {children}
        {edit && suggested !== undefined && (
          <p className="-mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-t border-hairline pt-2 text-body">
            <span className="text-text-2">Suggested price <span className="text-text tabular-nums">{fmtEur(suggested)}</span></span>
            <button type="button" onClick={() => start(suggested)} className={rowButton}>Use it</button>
          </p>
        )}
      </Panel>
      {edit && (
        <Dialog open={open} onClose={() => setOpen(false)} title={title}>
          <CarForm car={car} at={at} cost={cost} only={group} startPrice={price} suggested={suggested} done={() => (setOpen(false), showToast("Saved"))} />
        </Dialog>
      )}
    </div>
  );
}

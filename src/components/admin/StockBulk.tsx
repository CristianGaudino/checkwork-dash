"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { showToast } from "@/components/toast";
import { bulkStockAction } from "@/app/stock/actions";
import { PRICE_DROP_MAX_PCT } from "@/lib/admin/stock-admin-pure";
import { fmtEur } from "@/lib/admin/format";
import { adminButton, adminInput, choicePill, dangerButton, rowButton } from "./kit";
import { CheckIcon, PercentIcon, TrashIcon } from "@/components/stock/icons";
import { ConfirmDialog, type Confirm } from "./ActButton";

// Several cars at once (#104), for our own stock. Each row has a tick box (StockPick) tied to this bar by the `form` attribute, so the
// table stays a server component. Until a car is ticked a line says what ticking does; then the bar names the cars ticked and offers
// each change with a line on what it does: drop the price by euros or a percentage, mark sold, or delete. Each asks once, in the same
// dialog as a single car's delete. The bar stays in view while the list scrolls, so cars further down can be ticked too.
const FORM = "stock-bulk";
type Op = "price" | "sold" | "delete";

export function StockPick({ id, name }: { id: string; name: string }) {
  return (
    <label className="relative z-10 -m-3 flex size-11 cursor-pointer items-center justify-center">
      {/* A label, so a tap anywhere in the 44px ring ticks the box (a span would swallow it, above the row's link). */}
      <input type="checkbox" form={FORM} name="ids" value={id} data-name={name} aria-label={`Select ${name}`} className="size-5 shrink-0 accent-accent" />
    </label>
  );
}

const boxes = () => [...document.querySelectorAll<HTMLInputElement>(`input[form="${FORM}"][name="ids"]`)];

// On a phone the tick boxes are out of the rows until Select is pressed (<html data-picking>, the pick column's `hide`); Done puts them
// away again, unticked. From 640px the boxes are always there, and this button is not.
export function StockPickToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-picking", on);
    return () => document.documentElement.removeAttribute("data-picking");
  }, [on]);
  const toggle = () => {
    if (on) {
      for (const b of boxes()) b.checked = false;
      document.dispatchEvent(new Event("change")); // StockBulk recounts, and its bar goes
    }
    setOn(!on);
  };
  return (
    <button type="button" onClick={toggle} className={`${rowButton} sm:hidden`}>
      {on ? "Done" : "Select"}
    </button>
  );
}

export function StockBulk({ canDelete }: { canDelete: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const count = picked.length;
  const [op, setOp] = useState<Op | null>(null);
  const [unit, setUnit] = useState<"eur" | "pct">("eur");
  const [amount, setAmount] = useState("");
  const [asking, setAsking] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    const recount = () => setPicked(boxes().filter((b) => b.checked).map((b) => b.dataset.name ?? ""));
    document.addEventListener("change", recount);
    recount();
    return () => document.removeEventListener("change", recount);
  }, []);

  const setAll = (on: boolean) => {
    for (const b of boxes()) b.checked = on;
    setPicked(on ? boxes().map((b) => b.dataset.name ?? "") : []);
    if (!on) setOp(null);
  };
  const cars = count === 1 ? "1 car" : `${count} cars`;
  const drop = unit === "eur" ? fmtEur(Number(amount)) : `${amount}%`;
  // The question, taken when it is asked, so it holds still as the dialog fades out after the list has changed.
  const confirmOf = (o: Op): Confirm => ({
    title: o === "price" ? `Drop the price of ${cars} by ${drop}?` : o === "sold" ? `Mark ${cars} sold?` : `Delete ${cars}?`,
    text: o === "price" ? "The earlier price shows beside each new one on the website. Sold cars keep their price." : o === "sold" ? "They show as Sold on the website. Add each sale's details from its row. A car with a deposit held is left as it is." : "This cannot be undone. A car with a deposit held is left as it is.",
    yes: o === "price" ? "Drop the price" : o === "sold" ? "Mark sold" : "Delete",
    safe: o === "price",
  });
  const askOf = (o: Op) => (setConfirm(confirmOf(o)), setAsking(true));

  const run = () =>
    start(async () => {
      const f = new FormData();
      for (const b of boxes()) if (b.checked) f.append("ids", b.value);
      f.set("op", op!);
      if (op === "price") {
        f.set("amount", amount);
        f.set("unit", unit);
      }
      const r = await bulkStockAction(f);
      if ("error" in r) return setError(r.error);
      setAll(false);
      setAmount("");
      router.refresh();
      const done = op === "price" ? "Price dropped on" : op === "sold" ? "Marked sold:" : "Deleted";
      showToast(`${done} ${r.changed === 1 ? "1 car" : `${r.changed} cars`}${r.skipped ? `. ${r.skipped} left as ${r.skipped === 1 ? "it was" : "they were"}` : ""}`);
    });
  const ask = (o: Op) => {
    setError("");
    setOp(o);
    if (o !== "price") askOf(o);
  };
  const amountOk = /^\d+$/.test(amount) && Number(amount) >= 1 && (unit === "eur" || Number(amount) <= PRICE_DROP_MAX_PCT);

  // What is ticked, by name: three, then how many more.
  const names = picked.length > 3 ? `${picked.slice(0, 3).join(", ")} and ${picked.length - 3} more` : picked.join(", ");
  const choices: [Op, string, string, React.ReactNode][] = [
    ["price", "Drop the price", "Lower each price by euros or a percentage. The old price shows beside it.", <PercentIcon key="i" className="size-4" />],
    ["sold", "Mark sold", "Show them as Sold on the website. Add each sale's details after.", <CheckIcon key="i" className="size-4" />],
    ...(canDelete ? [["delete", "Delete", "Delete the cars, their costs and prep for good.", <TrashIcon key="i" className="size-4" />] as [Op, string, string, React.ReactNode]] : []),
  ];

  return (
    <>
      <form id={FORM} onSubmit={(e) => (e.preventDefault(), amountOk && askOf("price"))} hidden={count === 0} className="z-30 sm:sticky sm:top-[4rem] flex flex-col gap-3 rounded-card border border-accent bg-card p-4 shadow-lift lg:top-[5.5rem]">
      <div className="flex flex-wrap items-center gap-2">
        <p aria-live="polite" className="mr-auto flex min-w-0 flex-col">
          <span className="font-semibold">{count > 0 && `${cars} selected`}</span>
          <span className="line-clamp-1 text-meta text-text-2">{names}</span>
        </p>
        <button type="button" onClick={() => setAll(true)} className={rowButton}>Select all on this page</button>
        <button type="button" onClick={() => setAll(false)} className={rowButton}>Clear</button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {choices.map(([o, label, what, icon]) => (
          <div key={o} className="flex flex-col gap-1">
            <button type="button" aria-pressed={o === "price" ? op === "price" : undefined} aria-describedby={`${FORM}-${o}`} onClick={() => ask(o)} className={`${choicePill(op === o && o === "price")} justify-center ${o === "delete" ? "text-bad" : ""}`}>
              {icon}
              {label}
            </button>
            <span id={`${FORM}-${o}`} className="px-1 text-meta text-text-2">{what}</span>
          </div>
        ))}
      </div>
      {op === "price" && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-meta font-semibold">Drop by</span>
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.trim())} className={`${adminInput} w-32`} />
          </label>
          <div role="group" aria-label="In" className="flex gap-1">
            <button type="button" aria-pressed={unit === "eur"} onClick={() => setUnit("eur")} className={choicePill(unit === "eur")}>€</button>
            <button type="button" aria-pressed={unit === "pct"} onClick={() => setUnit("pct")} className={choicePill(unit === "pct")}>%</button>
          </div>
          <button type="submit" disabled={!amountOk || pending} className={adminButton}>Drop the price</button>
        </div>
      )}
      {error && <p role="alert" className="text-meta text-destructive">{error}</p>}
      {confirm && (
        <ConfirmDialog
          open={asking}
          confirm={confirm}
          yesClassName={confirm.safe ? adminButton : dangerButton}
          onYes={run}
          onClose={() => setAsking(false)}
        />
      )}
      </form>
    </>
  );
}

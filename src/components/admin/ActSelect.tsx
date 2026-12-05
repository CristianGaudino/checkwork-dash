"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDownIcon } from "@/components/stock/icons";
import { showToast } from "@/components/toast";
import { BUSY, errorOf, formOf } from "./ActButton";
import { adminInput } from "./kit";

type Act = (data: FormData) => Promise<unknown>;

// ChoiceAct's run for a control that is not one button (a drop-down, a dialog): posts `set` to the form action, refreshes the page, and says
// `done` in the toast with Undo (`back`), or the action's refusal. `ok` runs once it worked (a dialog closes), `failed` once it was refused.
export function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (action: Act, set: Record<string, string>, done: string, back?: Record<string, string>, then: { ok?: () => void; failed?: () => void } = {}) =>
    start(async () => {
      const error = errorOf(await action(formOf(set)));
      router.refresh();
      if (error) return (showToast(error), then.failed?.());
      then.ok?.();
      showToast(
        done,
        back &&
          (() =>
            start(async () => {
              const e = errorOf(await action(formOf(back)));
              router.refresh();
              if (e) showToast(e);
            })),
      );
    });
  return [pending, run] as const;
}

// One of a few values (a lead's stage, why it was lost, who has it) saved the moment one is picked, with Undo in the toast. The browser's own
// select (#298), not the Combobox: a control that saves at once should never look like a text box, select its text on a tap or raise a
// phone's keyboard, and a phone's own picker is the sheet. `field` is the name the action reads; `extra` goes with it.
// `done`: the toast, or (from a server page, which cannot pass a function) the words before the label picked ("Lost: ").
export function ActSelect({ id, label, value, options: given, action, field, extra, back, done }: { id?: string; label?: string; value: string; options: readonly (readonly [string, string])[]; action: Act; field: string; extra?: Record<string, string>; back?: Record<string, string>; done: string | ((label: string, value: string) => string) }) {
  const [pending, run] = useAct();
  // A stored value no longer offered (someone since removed from the team, a reason since dropped) stays shown, never the first option.
  const options = value && !given.some(([v]) => v === value) ? [[value, value] as const, ...given] : given;
  const [chosen, setChosen] = useState(value);
  // The page's value after a refresh (or someone else's change) wins over the one picked here.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setChosen(value);
  }
  return (
    <div aria-busy={pending || undefined} className={`relative ${BUSY}`}>
      <select
        id={id}
        aria-label={label}
        value={chosen}
        onChange={(e) => {
          const v = e.target.value;
          if (v === chosen || pending) return;
          setChosen(v);
          const picked = options.find(([o]) => o === v)?.[1] ?? v;
          run(action, { ...extra, [field]: v }, typeof done === "string" ? `${done}${picked}` : done(picked, v), back, { failed: () => setChosen(value) });
        }}
        className={`${adminInput} w-full cursor-pointer appearance-none pr-10`}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-text-2" />
    </div>
  );
}

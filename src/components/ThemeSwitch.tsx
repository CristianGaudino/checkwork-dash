"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY, THEMES, type Theme } from "@/lib/demo";

// The theme lives on <html data-theme>; this watches that attribute, so a control is right on first paint and after any change, wherever
// it was changed (the demo bar, or Settings, Appearance).
function subscribe(cb: () => void) {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => o.disconnect();
}
const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
export const useTheme = () => useSyncExternalStore(subscribe, read, () => "light" as Theme);

export function setTheme(t: Theme) {
  if (t === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  try {
    localStorage.setItem(THEME_KEY, t);
  } catch {
    // Private window or blocked storage: the choice lasts for this page view only.
  }
}

// Settings, Your account, Appearance (#302): Light or Dark as two native radios in a segmented track, kept on this device as the demo bar's
// switch is.
const LABELS: Record<Theme, string> = { light: "Light", dark: "Dark" };
export function ThemeSwitch() {
  const theme = useTheme();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-meta font-semibold">Theme</legend>
      <div className="inline-flex max-w-full self-start rounded-control bg-hairline p-1 dark:bg-surface dark:ring-1 dark:ring-inset dark:ring-hairline">
        {THEMES.map((t) => (
          <label key={t} className="relative inline-flex min-h-11 min-w-24 cursor-pointer items-center justify-center rounded-[calc(var(--radius-control)-4px)] px-4 text-meta font-medium text-text-2 has-checked:bg-card has-checked:text-text has-checked:shadow-[0_1px_3px_rgb(22_26_51/0.18)] has-focus-visible:outline-2 has-focus-visible:outline-accent dark:has-checked:bg-hairline">
            <input type="radio" name="theme" value={t} checked={theme === t} onChange={() => setTheme(t)} className="sr-only" />
            {LABELS[t]}
          </label>
        ))}
      </div>
      <p className="text-meta text-text-2">Kept on this device.</p>
    </fieldset>
  );
}

import { TIME_ZONE as timeZone } from "@/lib/site";
import { HOUR } from "@/lib/time";
import { fmtEur, fmtNum } from "@/lib/stock/format";

// The site's own money and number formats (src/lib/stock/format.ts), here too: one way of writing them everywhere.
export { fmtEur, fmtNum } from "@/lib/stock/format";

// Irish time, whatever zone the server runs in (a Worker runs in UTC): a 11:00 test drive reads 11:00 in summer too. No server-only
// imports: the lead forms use these in the browser.
const date = new Intl.DateTimeFormat("en-IE", { day: "numeric", month: "short", year: "numeric", timeZone });
const dateTimeOpts = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone } as const;
const dateTime = new Intl.DateTimeFormat("en-IE", dateTimeOpts);
const dateTimeYear = new Intl.DateTimeFormat("en-IE", { ...dateTimeOpts, year: "numeric" });

const time = new Intl.DateTimeFormat("en-IE", { hour: "2-digit", minute: "2-digit", timeZone });
// A calendar day (YYYY-MM-DD) in words, read at noon UTC so no zone moves it to the day before: the diary's headings and day strips.
const utc = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IE", { ...o, timeZone: "UTC" });
const DAY_STYLES = {
  long: utc({ weekday: "long", day: "numeric", month: "long" }), // Thursday, 12 November
  dayMonth: utc({ day: "numeric", month: "long" }), // 12 November
  weekday: utc({ weekday: "short" }), // Thu
  day: utc({ day: "numeric" }), // 12
  month: utc({ month: "short" }), // Nov
  monthYear: utc({ month: "long", year: "numeric" }), // November 2026
} as const;
// The styles that name the month, with the year, for a day outside this Irish year (#190): "14 March 2023", and "Tue 14 Mar 2023" when
// weekday, day and month are put together. A weekday or a day number alone is only ever a part of one of those.
const DAY_STYLES_YEAR = {
  long: utc({ weekday: "long", day: "numeric", month: "long", year: "numeric" }), // Tuesday 14 March 2023
  dayMonth: utc({ day: "numeric", month: "long", year: "numeric" }), // 14 March 2023
  month: utc({ month: "short", year: "numeric" }), // Mar 2023
} as const;
const otherYear = (day: string, now: number) => day.slice(0, 4) !== dublinDay(now).slice(0, 4);

// Some engines write September "Sept" beside "Oct": every short month is three letters.
export const threeLetter = (s: string) => s.replace(/\bSept\b/, "Sep"); // a whole word: never the "Sept" in "September" (#40)
export const fmtDate = (t: number | string) => threeLetter(date.format(new Date(t)));
export const fmtTime = (t: number) => time.format(t);
export const fmtDay = (iso: string, style: keyof typeof DAY_STYLES = "long", now = Date.now()) =>
  threeLetter(((otherYear(iso, now) && DAY_STYLES_YEAR[style as keyof typeof DAY_STYLES_YEAR]) || DAY_STYLES[style]).format(new Date(`${iso}T12:00:00Z`)));
// Whole days from a listed day (YYYY-MM-DD) to today in Ireland, never below 0: how long a car has been in stock.
export const daysSince = (day: string, now = Date.now()) => Math.max(0, Math.round((Date.parse(`${dublinDay(now)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000));
// With the year when the moment is not in this Irish year: "29 Feb 2024, 23:03".
export const fmtDateTime = (t: number | string, now = Date.now()) => threeLetter((otherYear(dublinDay(new Date(t).getTime()), now) ? dateTimeYear : dateTime).format(new Date(t)));
// A count with its word, singular for one: "1 review", "12 reviews", "1,284 cars".
export const plural = (n: number, one: string, many = `${one}s`) => `${fmtNum(n)} ${n === 1 ? one : many}`;
// The Irish calendar day of a moment, as YYYY-MM-DD ("today" for follow-ups and sales), and a day n days on.
export const dublinDay = (t: number = Date.now()) => new Date(t).toLocaleDateString("en-CA", { timeZone });
export const dublinDateTime = (t: number) => new Date(t).toLocaleString("sv-SE", { timeZone }).slice(0, 16); // "2026-11-11 14:30", as spreadsheets read it
// A real calendar day as YYYY-MM-DD. The shape alone lets "2026-13-45" through (and the page that shows it then fails), and JavaScript reads
// "2026-02-31" as 3 March, so the day must read back as itself.
export const isIsoDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;
export const isIsoMonth = (s: string) => /^\d{4}-\d{2}$/.test(s) && isIsoDay(`${s}-01`);
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// A day and a time said in Irish time, as the moment they mean. Tries the offset twice so the hour that clocks change on still lands right.
export function dublinMs(date: string, time: string): number {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const offset = (ms: number) => {
    const name = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "shortOffset" }).formatToParts(new Date(ms)).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    return Number(/GMT([+-]\d+)?/.exec(name)?.[1] ?? 0) * HOUR;
  };
  return guess - offset(guess - offset(guess));
}
// The same day n months on, or the month's last day when it is shorter ("2026-12-31" plus 2 is "2027-02-28").
export function addMonths(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0));
  return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), Math.min(d, last.getUTCDate()))).toISOString().slice(0, 10);
}
// `count` months from `from` (YYYY-MM) on, as [value, label] pairs for a drop-down: an empty month box reads "--------- ----" in Chrome.
export const monthChoices = (from: string, count: number) =>
  Array.from({ length: count }, (_, i) => addMonths(`${from}-01`, i).slice(0, 7)).map((m) => [m, fmtDay(`${m}-01`, "monthYear")] as const);
// A figure read at a glance (#206): tiles, chart labels, headline totals. Under 1,000 it is the full figure. From 1,000 it is in thousands,
// and in millions once it would read 1,000k (from 999,500): one decimal below 100 of the unit ("12.4k", "€1.2m"), whole from there ("118k"), never a ".0" ("€1m").
// Prices, costs, margins, deposits, bills, finance and every table keep fmtEur and fmtNum. Worked from whole numbers, so 9,950 is "10k".
function compact(n: number, eur: boolean) {
  const a = Math.abs(n);
  if (a < 1000 || !Number.isFinite(n)) return eur ? fmtEur(n) : fmtNum(n); // NaN or Infinity: never "NaNm"
  const at = (size: number) => (a < size * 100 - size / 20 ? Math.round(a / (size / 10)) / 10 : Math.round(a / size));
  const [v, unit] = at(1e3) < 1000 ? [at(1e3), "k"] : [at(1e6), "m"];
  return `${n < 0 ? "-" : ""}${eur ? "€" : ""}${fmtNum(v)}${unit}`;
}
export const fmtCompact = (n: number) => compact(n, false);
export const fmtCompactEur = (n: number) => compact(n, true);
export const fmtPct = (n: number) => `${n.toFixed(1)}%`; // always one decimal, so 20.0% and 20.1% line up
// A rate per 100 in words (#240: never "per 100"): "2 in every 100", and under one "1 in every 250" rather than "0.4". Not for 0.
// More leads than counted visits (a blocked beacon) reads as 100.
export const inEvery = (rate: number) => (rate >= 1 ? `${Math.round(Math.min(rate, 100))} in every 100` : `1 in every ${Math.round(100 / rate)}`);

const rtf = new Intl.RelativeTimeFormat("en-IE", { numeric: "auto" });
// "2 hours ago", "yesterday": for a list where the order of events matters more than the exact time. Past a week, the day ("12 November",
// "25 November 2021" in another year), never "1,825 days ago". In a sentence use fmtAgoOn.
const pastAWeek = (t: number | string, now: number) => Math.round(Math.abs(new Date(t).getTime() - now) / 86_400_000) > 7;
export function fmtAgo(t: number | string, now = Date.now()) {
  const s = Math.round((new Date(t).getTime() - now) / 1000);
  if (pastAWeek(t, now)) return fmtDay(dublinDay(new Date(t).getTime()), "dayMonth", now);
  for (const [unit, secs] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const) if (Math.abs(s) >= secs) return rtf.format(Math.round(s / secs), unit);
  return "just now";
}
// fmtAgo in a sentence: "Came in 2 hours ago", "Came in on 12 November".
export const fmtAgoOn = (t: number | string, now = Date.now()) => `${pastAWeek(t, now) ? "on " : ""}${fmtAgo(t, now)}`;

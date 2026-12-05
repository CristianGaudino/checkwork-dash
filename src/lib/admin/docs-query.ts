import { and, or, sql, type SQL } from "drizzle-orm";
import { adminDocs } from "@/lib/db/schema";

// A read of part of a collection (#276): which records, in what order, how many. One description, read two ways: as SQL over the JSON on
// D1 (json_extract on `data`) and as a test on each record in memory (dev, E2E), so the two give the same answer. Fields are the record's
// own top-level fields. A missing field is null in both, and = and != treat it as a value (SQL's IS and IS NOT), so `["assignedTo", "=",
// null]` finds the leads nobody has. A comparison (<, >) with null is false in both, as is `in`; `not in` holds for null in both.
type Value = string | number | boolean;
export type Cond =
  | [field: string, op: "=" | "!=", value: Value | null]
  | [field: string, op: "<" | "<=" | ">" | ">=", value: Value]
  | [field: string, op: "in" | "not in", values: Value[]]
  | { or: Cond[][] };
export type Query = { where?: Cond[]; order?: [field: string, dir: "asc" | "desc"]; limit?: number; offset?: number };

// Only a plain name: it goes into the SQL as written, so the path is a literal and the expression indexes (drizzle/0007) match it.
const FIELD = /^[A-Za-z][A-Za-z0-9_]*$/;
function field(name: string): SQL {
  if (!FIELD.test(name)) throw new Error(`admin_docs: not a field name: ${name}`);
  return sql`json_extract(${adminDocs.data}, ${sql.raw(`'$.${name}'`)})`;
}
const bound = (v: Value) => (typeof v === "boolean" ? Number(v) : v); // json_extract gives true and false as 1 and 0

function condSql(c: Cond): SQL {
  if (!Array.isArray(c)) return or(...c.or.map((all) => and(...all.map(condSql))))!;
  const [name, op, v] = c;
  const f = field(name);
  if (op === "in" || op === "not in") {
    const list = sql.join((v as Value[]).map((x) => sql`${bound(x)}`), sql`, `);
    if (!(v as Value[]).length) return op === "in" ? sql`0` : sql`1`;
    return op === "in" ? sql`${f} IN (${list})` : sql`(${f} IS NULL OR ${f} NOT IN (${list}))`;
  }
  const x = v === null ? null : bound(v as Value);
  if (op === "=") return sql`${f} IS ${x}`;
  if (op === "!=") return sql`${f} IS NOT ${x}`;
  return sql`${f} ${sql.raw(op)} ${x}`;
}
export const whereSql = (where: Cond[] = []): SQL | undefined => (where.length ? and(...where.map(condSql)) : undefined);
// The order, then the order the records were written in (rowid; memory keeps the same), as a whole-collection read gives them: records
// with the same value keep the order they had in list(), and a page never repeats one.
export const orderSql = (order: Query["order"]): SQL[] => [...(order ? [order[1] === "desc" ? sql`${field(order[0])} DESC` : sql`${field(order[0])} ASC`] : []), sql`rowid ASC`];

// The same, in memory. Values as SQLite compares them: null first, then numbers (true and false as 1 and 0), then text.
const val = (doc: Record<string, unknown>, name: string): Value | null => {
  const v = doc[name];
  return typeof v === "string" || typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : null;
};
const rank = (v: Value | null) => (v === null ? 0 : typeof v === "string" ? 2 : 1);
const compare = (a: Value | null, b: Value | null) => rank(a) - rank(b) || (a === b || a === null ? 0 : a! < b! ? -1 : 1);

export function matches(doc: Record<string, unknown>, where: Cond[] = []): boolean {
  return where.every((c) => {
    if (!Array.isArray(c)) return c.or.some((all) => matches(doc, all));
    const [name, op, v] = c;
    const x = val(doc, name);
    if (op === "in" || op === "not in") {
      const hit = x !== null && (v as Value[]).some((y) => compare(x, bound(y)) === 0);
      return op === "in" ? hit : !hit;
    }
    const y = v === null ? null : bound(v as Value);
    if (op === "=") return compare(x, y) === 0;
    if (op === "!=") return compare(x, y) !== 0;
    if (x === null || y === null) return false;
    const d = compare(x, y);
    return op === "<" ? d < 0 : op === "<=" ? d <= 0 : op === ">" ? d > 0 : d >= 0;
  });
}

export function runQuery<T extends { id: string }>(docs: Iterable<T>, q: Query = {}): T[] {
  const [name, dir] = q.order ?? [undefined, "asc"];
  if (name !== undefined && !FIELD.test(name)) throw new Error(`admin_docs: not a field name: ${name}`);
  const rows = [...docs].filter((d) => matches(d, q.where)); // in the order written, as rowid on D1
  if (name !== undefined) rows.sort((a, b) => (dir === "desc" ? -1 : 1) * compare(val(a, name), val(b, name))); // stable: ties keep it
  const from = q.offset ?? 0;
  return rows.slice(from, q.limit === undefined ? undefined : from + q.limit);
}

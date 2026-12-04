// How many rows a table page holds: the person's choice from the footer (?per=), else 25. Anything else is the default, never trusted.
export const PER_PAGE = [10, 25, 50, 100] as const;
export const PER_PAGE_DEFAULT = 25;
export const perPage = (asked: string | undefined) => (PER_PAGE as readonly number[]).find((n) => String(n) === asked) ?? PER_PAGE_DEFAULT;
// Which page of `total` rows the URL asks for (?page=, 1-based), clamped so a stale link past the end shows the last page, never an empty
// one; `offset` is its first row. For a list read a page at a time (#276) and for one cut from memory (paginate) alike.
export function pageAt(total: number, asked: string | undefined, size: number) {
  const pageCount = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pageCount, Math.max(1, Number.parseInt(asked ?? "1", 10) || 1));
  return { page, pageCount, offset: (page - 1) * size };
}

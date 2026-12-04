import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { defineCollection } = await import("./docs");

type Item = { id: string; n: number };

describe("defineCollection (memory, no D1 binding)", () => {
  it("starts from its seed, and keeps put and remove", async () => {
    const c = defineCollection<Item>("t-basic", () => [{ id: "a", n: 1 }]);
    expect(await c.list()).toEqual([{ id: "a", n: 1 }]);
    await c.put({ id: "b", n: 2 });
    await c.put({ id: "a", n: 9 });
    expect((await c.list()).map((d) => d.n).sort()).toEqual([2, 9]);
    expect(await c.get("a")).toEqual({ id: "a", n: 9 });
    await c.remove("a");
    expect(await c.get("a")).toBeUndefined();
  });

  it("seeds once: emptying the collection does not bring the seed back, reset does", async () => {
    const seed = vi.fn(() => [{ id: "a", n: 1 }]);
    const c = defineCollection<Item>("t-seed", seed);
    await c.remove("a");
    expect(await c.list()).toEqual([]);
    expect(seed).toHaveBeenCalledTimes(1);
    await c.reset();
    expect(await c.list()).toEqual([{ id: "a", n: 1 }]);
  });

  it("keeps collections apart", async () => {
    const x = defineCollection<Item>("t-x", () => []);
    const y = defineCollection<Item>("t-y", () => []);
    await x.put({ id: "same", n: 1 });
    expect(await y.get("same")).toBeUndefined();
  });

  it("update with a blank makes a missing record, and two changes at once both land (#271)", async () => {
    const c = defineCollection<{ id: string; lines: number[] }>("t-blank", () => []);
    const add = (n: number) => c.update("car", async (p) => (await Promise.resolve(), { ...p, lines: [...p.lines, n] }), { id: "car", lines: [] });
    await Promise.all([add(1), add(2)]);
    expect((await c.get("car"))!.lines.sort()).toEqual([1, 2]);
    expect(await c.update("other", (p) => p)).toBeUndefined(); // no blank: nothing made
  });

  it("find, count, getMany and distinct read part of the collection in memory as on D1 (docs-query.int.test.ts)", async () => {
    const c = defineCollection<Item & { s?: string }>("t-find", () => Array.from({ length: 30 }, (_, i) => ({ id: `r${String(i).padStart(2, "0")}`, n: i, s: i % 2 ? "odd" : undefined })));
    expect((await c.find({ where: [["s", "=", "odd"]], order: ["n", "desc"], limit: 3, offset: 1 })).map((r) => r.n)).toEqual([27, 25, 23]);
    expect(await c.count([["s", "=", null]])).toBe(15);
    expect((await c.getMany(["r01", "nope", "r01"])).map((r) => r.id)).toEqual(["r01"]);
    expect(await c.distinct("s")).toEqual(["odd"]);
  });
});

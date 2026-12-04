import { describe, expect, it } from "vitest";
import { z } from "zod";
import { euros, fieldErrors } from "./validation";

describe("fieldErrors", () => {
  it("gives the first message for each field", () => {
    const r = z.object({ name: z.string().min(1, "Enter a name").min(3, "Too short"), age: z.number("Enter an age") }).safeParse({ name: "", age: "x" });
    expect(r.success).toBe(false);
    if (!r.success) expect(fieldErrors(r.error)).toEqual({ name: "Enter a name", age: "Enter an age" });
  });
});

describe("euros", () => {
  const said = (r: { error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message;
  it("says an amount below the least is too low, not that it is not whole euros", () => {
    expect(said(euros(100).safeParse("-50"))).toBe("Enter an amount above zero");
    expect(said(euros(100, 0).safeParse("-50"))).toBe("The amount can't be below zero");
    expect(said(euros(100).safeParse("12.5"))).toBe("Enter the amount in whole euros");
    expect(euros(100, 0).safeParse("0").success).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { scrolledPast } from "./ContactBar";

describe("when a record's Call and WhatsApp strip shows (#300)", () => {
  const root = { top: 56 }; // the observer's box: the screen under the top bar
  it("shows once the header's buttons have gone up under the top bar", () => {
    expect(scrolledPast({ isIntersecting: false, boundingClientRect: { bottom: 40 }, rootBounds: root })).toBe(true);
  });
  it("hides while they are in view, and when they are below the screen rather than above it", () => {
    expect(scrolledPast({ isIntersecting: true, boundingClientRect: { bottom: 200 }, rootBounds: root })).toBe(false);
    expect(scrolledPast({ isIntersecting: false, boundingClientRect: { bottom: 900 }, rootBounds: root })).toBe(false);
  });
  it("reads the top bar's height when the browser gives no box", () => {
    expect(scrolledPast({ isIntersecting: false, boundingClientRect: { bottom: 50 }, rootBounds: null })).toBe(true);
  });
});

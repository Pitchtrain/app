import { describe, expect, it } from "vitest";
import { isJitMissing } from "./jit";

function sequence(...ratios: Array<number | null>) {
  return () => ratios.shift() ?? null;
}

describe("isJitMissing", () => {
  it("reports missing JIT when every attempt is slow", () => {
    expect(isJitMissing(sequence(4.5, 5.8, 16))).toBe(true);
  });

  it("ignores a load spike", () => {
    expect(isJitMissing(sequence(9, 9, 0.3))).toBe(false);
  });

  it("does not block when the timer is too coarse to measure", () => {
    expect(isJitMissing(sequence(9, null))).toBe(false);
  });

  it("passes on this JIT-enabled runtime", () => {
    expect(isJitMissing()).toBe(false);
  });
});

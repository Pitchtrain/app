import { describe, expect, it } from "vitest";
import { journalSizeBytes, sessionSizeBytes } from "./size";

describe("sessionSizeBytes", () => {
  it("adds a Pitch trace estimate to the Recording bytes", () => {
    // One minute at 60 Hz: 3,600 samples of about 185 bytes each.
    expect(
      sessionSizeBytes({ audioSizeBytes: 240_000, sampleCount: 3_600 }),
    ).toBe(240_000 + 666_000);
  });

  it("is the Recording size for a Session without samples", () => {
    expect(sessionSizeBytes({ audioSizeBytes: 1_000, sampleCount: 0 })).toBe(
      1_000,
    );
  });
});

describe("journalSizeBytes", () => {
  it("sums every Session including its Pitch trace", () => {
    expect(
      journalSizeBytes([
        { audioSizeBytes: 1_000, sampleCount: 10 },
        { audioSizeBytes: 2_000, sampleCount: 0 },
      ]),
    ).toBe(1_000 + 1_850 + 2_000);
  });

  it("is zero for an empty Journal", () => {
    expect(journalSizeBytes([])).toBe(0);
  });
});

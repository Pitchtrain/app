import { describe, expect, it } from "vitest";
import { createTraceSampler } from "./traceSampler";

// Frame times for a display at `hz` over `seconds`, with deterministic jitter.
function frameTimes(hz: number, seconds: number, jitterMs = 0) {
  const times: number[] = [];
  const interval = 1000 / hz;
  for (let i = 0; i * interval <= seconds * 1000; i += 1) {
    const jitter = jitterMs * Math.sin(i * 12.9898);
    times.push(Math.max(0, i * interval + jitter));
  }
  return times;
}

function countAccepted(times: number[]) {
  const sampler = createTraceSampler();
  return times.filter((time) => sampler.accept(time)).length;
}

describe("createTraceSampler", () => {
  it.each([
    [60, 0],
    [60, 2],
    [59.94, 1],
    [90, 1],
    [120, 0],
    [120, 1],
    [144, 1],
  ])(
    "takes about 60 samples per second on a %s Hz display (jitter %s ms)",
    (hz, jitter) => {
      const count = countAccepted(frameTimes(hz, 10, jitter));
      expect(count).toBeGreaterThanOrEqual(590);
      expect(count).toBeLessThanOrEqual(601);
    },
  );

  it("keeps every frame of a slower display", () => {
    expect(countAccepted(frameTimes(30, 10))).toBe(301);
  });

  it("takes the first frame", () => {
    expect(createTraceSampler().accept(0)).toBe(true);
  });

  it("does not burst after a stalled frame", () => {
    const sampler = createTraceSampler();
    sampler.accept(0);
    expect(sampler.accept(500)).toBe(true);
    expect(sampler.accept(500 + 1000 / 120)).toBe(false);
    expect(sampler.accept(500 + 1000 / 60)).toBe(true);
  });

  it("starts over after reset", () => {
    const sampler = createTraceSampler();
    sampler.accept(0);
    sampler.accept(1000);
    sampler.reset();
    expect(sampler.accept(0)).toBe(true);
  });
});

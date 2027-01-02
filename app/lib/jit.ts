import { isbot } from "isbot";

const ATTEMPTS = 3;
/**
 * JS loop time divided by native sort time; the division cancels out device speed.
 * Measured on an M-series Mac: about 0.2-0.3 with JIT (JavaScriptCore without its
 * optimizing tiers: 1.8), 4.1-4.6 with V8's optimizers off, 5.5 and up without JIT.
 */
const MAX_RATIO = 3;
const DATA_LENGTH = 200_000;
const LOOP_PASSES = 10;

// Keeps the loop's result alive so engines cannot drop the loop.
let sink = 0;

function measureRatio(): number | null {
  const data = Float64Array.from(
    { length: DATA_LENGTH },
    (_, i) => (i * 7919 + ((i * i) % 1009)) % 199_999,
  );

  const loopStart = performance.now();
  let sum = 0;
  for (let pass = 0; pass < LOOP_PASSES; pass++) {
    for (let i = 0; i < data.length; i++) {
      sum += data[i] * data[(i + pass) % data.length];
    }
  }
  const sortStart = performance.now();
  data.sort();
  const end = performance.now();
  sink += sum + data[0];

  const sortMs = end - sortStart;
  // Coarse privacy timers can report 0 ms: that says nothing about JIT.
  return sortMs > 0 ? (sortStart - loopStart) / sortMs : null;
}

/** True only when every attempt is slow, so a brief load spike does not count. */
export function isJitMissing(measure: () => number | null = measureRatio) {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const ratio = measure();
    if (ratio == null || ratio <= MAX_RATIO) return false;
  }
  return true;
}

let cached: boolean | undefined;

/** Measures once per page load; crawlers are never blocked. */
export function isJitBlocked(): boolean {
  cached ??= !isbot(navigator.userAgent) && isJitMissing();
  return cached;
}

export const PITCH_TRACE_RATE_HZ = 60;

/**
 * Thins animation frames to a fixed Pitch trace rate, whatever the display
 * refresh rate. Due times advance on a fixed grid so frame jitter neither
 * drops nor doubles samples; after a stall the grid restarts at the frame.
 */
export function createTraceSampler(rateHz = PITCH_TRACE_RATE_HZ) {
  const intervalMs = 1000 / rateHz;
  // Frames up to a quarter interval early still count, absorbing jitter.
  const toleranceMs = intervalMs / 4;
  let nextDueMs: number | null = null;

  return {
    accept(timeMs: number): boolean {
      if (nextDueMs != null && timeMs < nextDueMs - toleranceMs) return false;
      nextDueMs =
        nextDueMs == null || timeMs - nextDueMs > intervalMs
          ? timeMs + intervalMs
          : nextDueMs + intervalMs;
      return true;
    },
    reset() {
      nextDueMs = null;
    },
  };
}

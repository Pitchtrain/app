import type { SessionSummary } from "~/types";

// A stored PitchSample is about 185 bytes (measured with v8.serialize on a
// typical sample); its export CSV row is shorter, so this errs on the high side.
export const PITCH_SAMPLE_BYTES = 185;

type SizedSession = Pick<SessionSummary, "audioSizeBytes" | "sampleCount">;

/** Estimated size of a Session: its Recording plus its Pitch trace. */
export function sessionSizeBytes(session: SizedSession): number {
  return session.audioSizeBytes + session.sampleCount * PITCH_SAMPLE_BYTES;
}

/** Estimated size of the whole Journal. */
export function journalSizeBytes(sessions: SizedSession[]): number {
  return sessions.reduce((sum, session) => sum + sessionSizeBytes(session), 0);
}

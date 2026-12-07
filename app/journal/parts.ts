import type { SessionSummary } from "~/types";

/** About 200 MB: what an iPhone can zip and share without the page being killed (ADR 0002). */
export const PART_MAX_BYTES = 200 * 1024 * 1024;

// A Pitch trace CSV row with unrounded times and confidences is about this long.
const CSV_ROW_BYTES = 100;

export type JournalPart = {
  sessionIds: string[];
  firstCreatedAt: number;
  lastCreatedAt: number;
  sizeBytes: number;
};

/** Estimated size of a Session inside an export ZIP: its Recording plus its Pitch trace CSV. */
function exportSizeBytes(session: SessionSummary): number {
  return session.audioSizeBytes + session.sampleCount * CSV_ROW_BYTES;
}

/** Groups Sessions oldest first into Parts; only a single oversized Session exceeds maxBytes. */
export function planJournalParts(
  sessions: SessionSummary[],
  maxBytes = PART_MAX_BYTES,
): JournalPart[] {
  const parts: JournalPart[] = [];
  let current: JournalPart | null = null;
  for (const session of [...sessions].sort(
    (a, b) => a.createdAt - b.createdAt,
  )) {
    const size = exportSizeBytes(session);
    if (!current || current.sizeBytes + size > maxBytes) {
      current = {
        sessionIds: [],
        firstCreatedAt: session.createdAt,
        lastCreatedAt: session.createdAt,
        sizeBytes: 0,
      };
      parts.push(current);
    }
    current.sessionIds.push(session.id);
    current.lastCreatedAt = session.createdAt;
    current.sizeBytes += size;
  }
  return parts;
}

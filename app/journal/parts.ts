import type { SessionSummary } from "~/types";
import { sessionSizeBytes } from "./size";

/** About 200 MB: what an iPhone can zip and share without the page being killed (ADR 0002). */
export const PART_MAX_BYTES = 200 * 1024 * 1024;

export type JournalPart = {
  sessionIds: string[];
  firstCreatedAt: number;
  lastCreatedAt: number;
  sizeBytes: number;
};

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
    const size = sessionSizeBytes(session);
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

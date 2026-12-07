import type { JournalTag, SessionSummary } from "~/types";
import {
  JournalUpgradeBlockedError,
  listSessionSummaries,
  listTags,
} from "./db";

export type JournalLoadResult = {
  /** null when that read failed. */
  sessions: SessionSummary[] | null;
  tags: JournalTag[] | null;
  /** Both reads succeeded; only then may the Journal be written to. */
  loaded: boolean;
  /** A storage upgrade waits for other tabs to close. */
  blocked: boolean;
};

/** Loads Session summaries and Tags independently, so one failing keeps the other. */
export async function loadJournal(
  read = { sessions: listSessionSummaries, tags: listTags },
): Promise<JournalLoadResult> {
  const [sessions, tags] = await Promise.allSettled([
    read.sessions(),
    read.tags(),
  ]);
  for (const result of [sessions, tags]) {
    if (result.status === "rejected") console.error(result.reason);
  }
  const value = <T>(result: PromiseSettledResult<T>) =>
    result.status === "fulfilled" ? result.value : null;
  return {
    sessions: value(sessions),
    tags: value(tags),
    loaded: sessions.status === "fulfilled" && tags.status === "fulfilled",
    blocked: [sessions, tags].some(
      (result) =>
        result.status === "rejected" &&
        result.reason instanceof JournalUpgradeBlockedError,
    ),
  };
}

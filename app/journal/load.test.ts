import { describe, expect, it, vi } from "vitest";
import type { JournalTag, SessionSummary } from "~/types";
import { JournalUpgradeBlockedError } from "./db";
import { loadJournal } from "./load";

const tag: JournalTag = { id: "t1", label: "📚", color: "#00f", createdAt: 1 };
const summary: SessionSummary = {
  id: "s1",
  name: "Session",
  createdAt: 1,
  durationMs: 1000,
  tagIds: ["t1"],
  audioSizeBytes: 10,
  sampleCount: 3,
};

describe("loadJournal", () => {
  it("keeps Tags when the Sessions load fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await loadJournal({
      sessions: () => Promise.reject(new Error("killed")),
      tags: () => Promise.resolve([tag]),
    });

    expect(result).toEqual({
      sessions: null,
      tags: [tag],
      loaded: false,
      blocked: false,
    });
  });

  it("loads on Retry after a failed load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const sessions = vi
      .fn<() => Promise<SessionSummary[]>>()
      .mockRejectedValueOnce(new Error("killed"))
      .mockResolvedValueOnce([summary]);
    const read = { sessions, tags: () => Promise.resolve([tag]) };

    expect((await loadJournal(read)).loaded).toBe(false);
    expect(await loadJournal(read)).toEqual({
      sessions: [summary],
      tags: [tag],
      loaded: true,
      blocked: false,
    });
  });

  it("reports an upgrade blocked by another tab", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const blocked = () => Promise.reject(new JournalUpgradeBlockedError());

    expect(await loadJournal({ sessions: blocked, tags: blocked })).toEqual({
      sessions: null,
      tags: null,
      loaded: false,
      blocked: true,
    });
  });
});

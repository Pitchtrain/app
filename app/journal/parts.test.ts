import { describe, expect, it } from "vitest";
import type { SessionSummary } from "~/types";
import { planJournalParts } from "./parts";

const MB = 1024 * 1024;

function summary(id: string, createdAt: number, mb: number): SessionSummary {
  return {
    id,
    name: id,
    createdAt,
    durationMs: 1000,
    tagIds: [],
    audioSizeBytes: mb * MB,
    sampleCount: 0,
  };
}

describe("planJournalParts", () => {
  it("groups Sessions oldest first into Parts of at most the Part size", () => {
    // Listed newest first, as the Journal list holds them.
    const sessions = [
      summary("d", 4, 30),
      summary("c", 3, 30),
      summary("b", 2, 40),
      summary("a", 1, 50),
    ];

    const parts = planJournalParts(sessions, 100 * MB);

    expect(parts.map((part) => part.sessionIds)).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(parts[0]).toMatchObject({
      firstCreatedAt: 1,
      lastCreatedAt: 2,
      sizeBytes: 90 * MB,
    });
    expect(parts[1]).toMatchObject({
      firstCreatedAt: 3,
      lastCreatedAt: 4,
      sizeBytes: 60 * MB,
    });
  });

  it("puts a Session larger than the Part size in a Part of its own", () => {
    const parts = planJournalParts(
      [summary("a", 1, 10), summary("big", 2, 250), summary("c", 3, 10)],
      100 * MB,
    );

    expect(parts.map((part) => part.sessionIds)).toEqual([
      ["a"],
      ["big"],
      ["c"],
    ]);
  });

  it("counts the Pitch trace towards a Part's size", () => {
    const withTrace = { ...summary("a", 1, 0), sampleCount: 10_000 };

    const [part] = planJournalParts([withTrace], 100 * MB);

    expect(part.sizeBytes).toBeGreaterThan(0);
  });

  it("returns one Part for a Journal below the Part size and none for an empty one", () => {
    expect(
      planJournalParts([summary("a", 1, 5), summary("b", 2, 5)], 100 * MB),
    ).toHaveLength(1);
    expect(planJournalParts([], 100 * MB)).toEqual([]);
  });
});

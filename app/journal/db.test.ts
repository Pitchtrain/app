import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PitchSample, SavedSession } from "~/types";
import {
  deleteTag,
  getSession,
  iterateSessions,
  listSessionSummaries,
  putSession,
  updateSessionMetadata,
} from "./db";
import { exportJournal, importJournal } from "./zip";

function sample(timeMs: number): PitchSample {
  return {
    timeMs,
    rawFrequencyHz: 200,
    smoothedFrequencyHz: 200,
    frequencyHz: 200,
    voiced: true,
    confidence: 0.9,
    inRange: true,
    deviationFromCenter: 0,
    status: "in-range",
  };
}

function makeSession(id: string, createdAt: number): SavedSession {
  return {
    id,
    name: `Session ${id}`,
    createdAt,
    durationMs: 1500,
    audioBlob: new Blob([new Uint8Array(id.length * 10)], {
      type: "audio/mp4",
    }),
    audioMimeType: "audio/mp4",
    samples: [sample(0), sample(10), sample(20)],
    rangeSnapshot: {
      id: "r",
      label: "R",
      minHz: 100,
      maxHz: 300,
      isCustom: false,
    },
    tagIds: ["t1"],
  };
}

beforeEach(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("indexedDB", new IDBFactory());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("journal storage", () => {
  it("lists Session summaries newest first, without Recording or Pitch trace", async () => {
    await putSession(makeSession("a", 1000));
    await putSession(makeSession("bb", 2000));

    const summaries = await listSessionSummaries();

    expect(summaries).toEqual([
      {
        id: "bb",
        name: "Session bb",
        createdAt: 2000,
        durationMs: 1500,
        tagIds: ["t1"],
        audioSizeBytes: 20,
        sampleCount: 3,
      },
      {
        id: "a",
        name: "Session a",
        createdAt: 1000,
        durationMs: 1500,
        tagIds: ["t1"],
        audioSizeBytes: 10,
        sampleCount: 3,
      },
    ]);
  });

  it("opens a full Session by id", async () => {
    await putSession(makeSession("a", 1000));

    const session = await getSession("a");

    expect(session?.samples).toHaveLength(3);
    expect(session?.audioBlob.size).toBe(10);
    expect(session?.audioBlob.type).toBe("audio/mp4");
    expect(await getSession("missing")).toBeNull();
  });

  it("renames and retags a Session without touching its Recording or Pitch trace", async () => {
    await putSession(makeSession("a", 1000));

    const updated = await updateSessionMetadata("a", {
      name: "Renamed",
      tagIds: ["t2"],
    });

    expect(updated).toMatchObject({ id: "a", name: "Renamed", tagIds: ["t2"] });
    const session = await getSession("a");
    expect(session?.name).toBe("Renamed");
    expect(session?.tagIds).toEqual(["t2"]);
    expect(session?.samples).toHaveLength(3);
    expect(session?.audioBlob.size).toBe(10);
  });

  it("rejects a metadata update for a missing Session", async () => {
    await expect(
      updateSessionMetadata("missing", { name: "x" }),
    ).rejects.toThrow();
  });

  it("deleting a Tag removes it from every Session", async () => {
    await putSession({ ...makeSession("a", 1000), tagIds: ["t1", "t2"] });
    await putSession({ ...makeSession("b", 2000), tagIds: ["t2"] });

    await deleteTag("t1");

    const summaries = await listSessionSummaries();
    expect(summaries.map((s) => s.tagIds)).toEqual([["t2"], ["t2"]]);
    expect((await getSession("a"))?.audioBlob.size).toBe(10);
  });
});

describe("journal export round trip", () => {
  it("exports Sessions read from storage and imports them unchanged", async () => {
    const a = makeSession("a", 1000);
    const b = { ...makeSession("bb", 2000), tagIds: [] };
    await putSession(b);
    await putSession(a);
    const tags = [{ id: "t1", label: "warmup", color: "#f00", createdAt: 1 }];

    const zip = await exportJournal(iterateSessions(), tags);
    const imported = await importJournal(zip);

    expect(imported.tags).toEqual(tags);
    const withoutAudio = ({ audioBlob: _, ...rest }: SavedSession) => rest;
    expect(imported.sessions.map(withoutAudio)).toEqual(
      [a, b].map(withoutAudio),
    );
    for (const [i, original] of [a, b].entries()) {
      const blob = imported.sessions[i].audioBlob;
      expect(blob.type).toBe(original.audioMimeType);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
        new Uint8Array(await original.audioBlob.arrayBuffer()),
      );
    }
  });
});

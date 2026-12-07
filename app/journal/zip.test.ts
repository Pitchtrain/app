import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { importJournal, UnsupportedJournalVersionError } from "./zip";

async function archiveWithManifest(manifest: unknown): Promise<Blob> {
  const zip = new JSZip();
  zip.file("manifest.json", JSON.stringify(manifest));
  return zip.generateAsync({ type: "blob" });
}

describe("importJournal version check", () => {
  it("imports a version 1 export", async () => {
    const result = await importJournal(
      await archiveWithManifest({ version: 1, sessions: [] }),
    );
    expect(result.sessions).toEqual([]);
  });

  it.each([
    ["newer", { version: 2, entries: [] }],
    ["missing", { sessions: [] }],
    ["not a number", { version: "1", sessions: [] }],
  ])("rejects a %s manifest version", async (_, manifest) => {
    await expect(
      importJournal(await archiveWithManifest(manifest)),
    ).rejects.toBeInstanceOf(UnsupportedJournalVersionError);
  });
});

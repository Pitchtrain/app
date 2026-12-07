import type { JournalTag, SavedSession } from "~/types";
import { bulkPut, bulkPutTags, listTags } from "./db";
import { mergeImportedTags } from "./tags";

/**
 * Writes an imported archive (a whole Journal or one Part) into storage.
 * Tags merge by label with the stored ones, so Parts can be imported in any order.
 */
export async function saveImportedJournal(imported: {
  sessions: SavedSession[];
  tags: JournalTag[];
}): Promise<void> {
  const existing = await listTags();
  const { tags, idRemap } = mergeImportedTags(existing, imported.tags);
  const existingIds = new Set(existing.map((tag) => tag.id));
  const sessions = idRemap.size
    ? imported.sessions.map((session) => ({
        ...session,
        tagIds: session.tagIds.map((id) => idRemap.get(id) ?? id),
      }))
    : imported.sessions;

  await bulkPutTags(tags.filter((tag) => !existingIds.has(tag.id)));
  await bulkPut(sessions);
}

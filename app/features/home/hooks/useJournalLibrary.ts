import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { toast } from "sonner";
import type { TFunction } from "i18next";
import type {
  JournalTag,
  PracticeSettings,
  ReadingSettings,
  RecordingSession,
  SavedSession,
  SessionSummary,
} from "~/types";
import { buildReadingArchive, mergeReadingArchive } from "~/reading";
import { buildPracticeArchive, mergePracticeSets } from "~/practice";
import {
  loadLibraryFilters,
  sanitizeLibraryFilters,
  saveLibraryFilters,
} from "~/readingLibraryFilters";
import {
  clearSessions,
  deleteSession,
  deleteTag,
  getSession,
  iterateSessions,
  listSessionSummaries,
  listTags,
  putSession,
  putTag,
  summarizeSession,
  updateSessionMetadata,
} from "~/journal/db";
import { loadJournal } from "~/journal/load";
import {
  beginJournalLoad,
  endJournalLoad,
  ensurePersistentStorage,
} from "~/journal/storage";
import { saveImportedJournal } from "~/journal/import";
import { planJournalParts, type JournalPart } from "~/journal/parts";
import {
  exportJournal,
  extensionForMimeType,
  importJournal,
  UnsupportedJournalVersionError,
} from "~/journal/zip";
import { deliverFile } from "~/lib/share";
import type { PendingShare } from "~/components/JournalExportPartsDialog";
import {
  createJournalTag,
  READING_SESSION_TAG_COLOR,
  READING_SESSION_TAG_LABEL,
} from "~/journal/tags";
import { buildSessionStamp } from "../sessionStamp";

type Args = {
  t: TFunction;
  recordingSession: RecordingSession | null;
  activeSessionId: string | null;
  setActiveSessionId: (id: string | null) => void;
  loadSavedSession: (session: SavedSession) => void;
  readingSettings: ReadingSettings;
  setReadingSettings: Dispatch<SetStateAction<ReadingSettings>>;
  practiceSettings: PracticeSettings;
  setPracticeSettings: Dispatch<SetStateAction<PracticeSettings>>;
};

export function useJournalLibrary({
  t,
  recordingSession,
  activeSessionId,
  setActiveSessionId,
  loadSavedSession,
  readingSettings,
  setReadingSettings,
  practiceSettings,
  setPracticeSettings,
}: Args) {
  const [journalSessions, setJournalSessions] = useState<SessionSummary[]>([]);
  const [journalTags, setJournalTags] = useState<JournalTag[]>([]);
  const [journalDrawerOpen, setJournalDrawerOpen] = useState(false);
  const [saveDialogSession, setSaveDialogSession] =
    useState<SessionSummary | null>(null);
  const [activeJournalTagId, setActiveJournalTagId] = useState<string | null>(
    null,
  );
  const [exportParts, setExportParts] = useState<JournalPart[] | null>(null);

  const [journalLoadState, setJournalLoadState] = useState<
    "loading" | "loaded" | "failed" | "blocked"
  >("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const journalLoaded = journalLoadState === "loaded";
  const [journalLoadInterrupted, setJournalLoadInterrupted] = useState(false);

  useEffect(() => {
    void ensurePersistentStorage();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setJournalLoadState("loading");
    if (beginJournalLoad()) setJournalLoadInterrupted(true);
    void loadJournal().then(({ sessions, tags, loaded, blocked }) => {
      if (cancelled) return;
      endJournalLoad();
      if (sessions) setJournalSessions(sessions);
      if (tags) setJournalTags(tags);
      setJournalLoadState(loaded ? "loaded" : blocked ? "blocked" : "failed");
      if (loaded) setJournalLoadInterrupted(false);
    });
    return () => {
      cancelled = true;
      // An abandoned load (StrictMode remount, retry) is not a crash.
      endJournalLoad();
    };
  }, [loadAttempt]);

  function retryJournalLoad() {
    setLoadAttempt((n) => n + 1);
  }

  async function ensureReadingSessionTag() {
    const existing = journalTags.find(
      (tag) => tag.label.trim() === READING_SESSION_TAG_LABEL,
    );
    if (existing) return existing;

    const tag = createJournalTag(
      READING_SESSION_TAG_LABEL,
      READING_SESSION_TAG_COLOR,
    );
    await putTag(tag);
    setJournalTags((prev) =>
      prev.some((item) => item.label.trim() === READING_SESSION_TAG_LABEL)
        ? prev
        : [...prev, tag],
    );
    return tag;
  }

  async function handleSave() {
    if (!recordingSession || !journalLoaded) return;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const defaultName = t("journal.defaultSessionName", {
      stamp: buildSessionStamp(recordingSession.createdAt),
    });
    try {
      const tagIds = recordingSession.readingMode
        ? [(await ensureReadingSessionTag()).id]
        : [];
      const saved: SavedSession = {
        id,
        name: defaultName,
        createdAt: recordingSession.createdAt,
        durationMs: recordingSession.durationMs,
        audioBlob: recordingSession.audioBlob,
        audioMimeType: recordingSession.audioBlob.type || "audio/webm",
        samples: recordingSession.samples,
        rangeSnapshot: recordingSession.rangeSnapshot,
        tagIds,
      };
      await putSession(saved);
      void ensurePersistentStorage({ onSave: true });
      const summary = summarizeSession(saved);
      setJournalSessions((prev) => [summary, ...prev]);
      setSaveDialogSession(summary);
      setActiveSessionId(saved.id);
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotSave"));
    }
  }

  function handleCreateJournalTag(label: string, color: string) {
    if (!journalLoaded) return null;
    const existing = journalTags.find(
      (tag) => tag.label.trim().toLowerCase() === label.trim().toLowerCase(),
    );
    if (existing) return existing;

    const tag = createJournalTag(label.trim(), color);
    setJournalTags((prev) => [...prev, tag]);
    void putTag(tag).catch((error) => {
      console.error(error);
      setJournalTags((prev) => prev.filter((item) => item.id !== tag.id));
      toast.error(t("journal.couldNotSaveTag"));
    });
    return tag;
  }

  async function handleSessionTagChange(id: string, tagIds: string[]) {
    const existing = journalSessions.find((s) => s.id === id);
    if (!existing) return;
    const uniqueTagIds = [...new Set(tagIds)];
    const updated: SessionSummary = { ...existing, tagIds: uniqueTagIds };
    setJournalSessions((prev) => prev.map((s) => (s.id === id ? updated : s)));
    setSaveDialogSession((current) =>
      current && current.id === id ? updated : current,
    );
    try {
      await updateSessionMetadata(id, { tagIds: uniqueTagIds });
    } catch (error) {
      console.error(error);
      setJournalSessions((prev) =>
        prev.map((s) => (s.id === id ? existing : s)),
      );
      setSaveDialogSession((current) =>
        current && current.id === id ? existing : current,
      );
      toast.error(t("journal.couldNotSaveTags"));
    }
  }

  function handleUpdateJournalTag(id: string, label: string, color: string) {
    const trimmed = label.trim();
    if (!trimmed || !journalLoaded) return;
    const existing = journalTags.find((tag) => tag.id === id);
    if (!existing) return;
    const duplicate = journalTags.find(
      (tag) =>
        tag.id !== id &&
        tag.label.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      toast.error(t("journal.duplicateTag"));
      return;
    }
    if (existing.label === trimmed && existing.color === color) return;
    const updated: JournalTag = { ...existing, label: trimmed, color };
    setJournalTags((prev) =>
      prev.map((tag) => (tag.id === id ? updated : tag)),
    );
    void putTag(updated).catch((error) => {
      console.error(error);
      setJournalTags((prev) =>
        prev.map((tag) => (tag.id === id ? existing : tag)),
      );
      toast.error(t("journal.couldNotSaveTag"));
    });
  }

  async function handleDeleteJournalTag(id: string) {
    if (!journalLoaded) return;
    const prevTags = journalTags;
    const prevSessions = journalSessions;
    setJournalTags((prev) => prev.filter((tag) => tag.id !== id));
    setJournalSessions((prev) =>
      prev.map((session) =>
        session.tagIds.includes(id)
          ? { ...session, tagIds: session.tagIds.filter((t) => t !== id) }
          : session,
      ),
    );
    if (activeJournalTagId === id) setActiveJournalTagId(null);
    try {
      await deleteTag(id);
    } catch (error) {
      console.error(error);
      setJournalTags(prevTags);
      setJournalSessions(prevSessions);
      toast.error(t("journal.couldNotDeleteTag"));
    }
  }

  async function handleLoadSession(id: string) {
    try {
      const saved = await getSession(id);
      if (!saved) {
        toast.error(t("journal.sessionNotFound"));
        return;
      }
      loadSavedSession(saved);
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotLoadSession"));
    }
  }

  async function handleRenameSession(id: string, name: string) {
    const existing = journalSessions.find((s) => s.id === id);
    if (!existing) return;
    try {
      const updated = await updateSessionMetadata(id, { name });
      setJournalSessions((prev) =>
        prev.map((s) => (s.id === id ? updated : s)),
      );
      setSaveDialogSession((current) =>
        current && current.id === id ? updated : current,
      );
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotRename"));
    }
  }

  async function handleDeleteSession(id: string) {
    try {
      await deleteSession(id);
      setJournalSessions((prev) => prev.filter((s) => s.id !== id));
      setActiveSessionId(activeSessionId === id ? null : activeSessionId);
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotDelete"));
    }
  }

  async function handleDownloadSessionById(id: string) {
    let fetched: SavedSession | null;
    try {
      fetched = await getSession(id);
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotLoadSession"));
      return;
    }
    if (!fetched) {
      toast.error(t("journal.sessionNotFound"));
      return;
    }
    const safeName = fetched.name.replace(/[^a-z0-9\-_.]+/gi, "_") || "session";
    const extension = extensionForMimeType(fetched.audioMimeType);
    try {
      await deliver(
        new Blob([fetched.audioBlob], { type: fetched.audioMimeType }),
        `${safeName}.${extension}`,
      );
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotDeliverFile"));
    }
  }

  /** Shares or downloads a file; offers a Share button if the tap that started it has expired. */
  async function deliver(blob: Blob, filename: string) {
    if ((await deliverFile(blob, filename)) === "blocked") {
      toast(t("journal.fileReady"), {
        // One id: a newer ready file replaces the older one, so only one Part stays in memory.
        id: "journal-file-ready",
        duration: Infinity,
        action: {
          label: t("journal.share"),
          onClick: () => {
            void deliver(blob, filename).catch((error) => {
              console.error(error);
              toast.error(t("journal.couldNotExport"));
            });
          },
        },
      });
    }
  }

  function exportArchives() {
    return {
      reading: {
        ...buildReadingArchive(readingSettings),
        libraryFilters: loadLibraryFilters(),
      },
      practiceSets: buildPracticeArchive(practiceSettings),
    };
  }

  /** Exports in one tap, or opens the Parts dialog when the Journal is too large for one file. */
  async function handleExportJournal() {
    if (!journalLoaded) return;
    const parts = planJournalParts(journalSessions);
    if (parts.length > 1) {
      setExportParts(parts);
      return;
    }
    const { reading, practiceSets } = exportArchives();
    if (
      journalSessions.length === 0 &&
      reading.texts.length === 0 &&
      practiceSets.length === 0
    )
      return;
    try {
      const blob = await exportJournal(
        iterateSessions(),
        journalTags,
        reading,
        practiceSets,
      );
      const stamp = new Date().toISOString().slice(0, 10);
      await deliver(blob, `pitchtrain-journal-${stamp}.zip`);
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotExport"));
    }
  }

  /**
   * Builds one Part from storage and hands it to the user; each Part carries the full manifest.
   * Returns a Share action when the tap that started it has expired: the Parts dialog shows it
   * in the Part's row, since a toast outside the modal dialog cannot be tapped.
   */
  async function handleExportPart(index: number): Promise<PendingShare | null> {
    if (!exportParts) return null;
    const part = exportParts[index];
    const { reading, practiceSets } = exportArchives();
    try {
      const blob = await exportJournal(
        iterateSessions(part.sessionIds),
        journalTags,
        reading,
        practiceSets,
      );
      const stamp = new Date().toISOString().slice(0, 10);
      const filename = `pitchtrain-journal-${stamp}-part-${index + 1}-of-${exportParts.length}.zip`;
      const share: PendingShare = async () => {
        try {
          return (await deliverFile(blob, filename)) === "blocked"
            ? share
            : null;
        } catch (error) {
          console.error(error);
          toast.error(t("journal.couldNotExport"));
          return null;
        }
      };
      return await share();
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotExport"));
      return null;
    }
  }

  async function handleImportJournal(file: File) {
    if (!journalLoaded) return;
    try {
      const imported = await importJournal(file);
      const readingTextCount = Array.isArray(imported.reading?.texts)
        ? imported.reading.texts.length
        : 0;
      const practiceSetCount = imported.practiceSets?.length ?? 0;
      if (
        imported.sessions.length === 0 &&
        readingTextCount === 0 &&
        practiceSetCount === 0
      ) {
        toast.info(t("journal.archiveEmpty"));
        return;
      }

      if (imported.reading) {
        setReadingSettings((prev) =>
          mergeReadingArchive(prev, imported.reading),
        );
        if (imported.reading.libraryFilters != null) {
          saveLibraryFilters(
            sanitizeLibraryFilters(imported.reading.libraryFilters),
          );
        }
      }

      if (imported.practiceSets) {
        setPracticeSettings((prev) =>
          mergePracticeSets(prev, imported.practiceSets),
        );
      }

      await saveImportedJournal(imported);
      const [mergedSessions, mergedTags] = await Promise.all([
        listSessionSummaries(),
        listTags(),
      ]);
      setJournalSessions(mergedSessions);
      setJournalTags(mergedTags);
      toast.success(
        t("journal.importedSessions", { count: imported.sessions.length }),
      );
    } catch (error) {
      console.error(error);
      toast.error(
        t(
          error instanceof UnsupportedJournalVersionError
            ? "journal.unsupportedVersion"
            : "journal.couldNotImport",
        ),
      );
    }
  }

  async function handleClearAllSessions() {
    if (!journalLoaded) return;
    if (
      !window.confirm(
        t("journal.clearAllConfirm", { count: journalSessions.length }),
      )
    ) {
      return;
    }
    try {
      await clearSessions();
      setJournalSessions([]);
      setActiveSessionId(null);
      toast.success(t("journal.cleared"));
    } catch (error) {
      console.error(error);
      toast.error(t("journal.couldNotClearAll"));
    }
  }

  const canExportJournal =
    journalLoaded &&
    (journalSessions.length > 0 ||
      buildReadingArchive(readingSettings).texts.length > 0 ||
      buildPracticeArchive(practiceSettings).length > 0);

  return {
    journalLoaded,
    journalLoadFailed:
      journalLoadState === "failed" || journalLoadState === "blocked",
    journalUpgradeBlocked: journalLoadState === "blocked",
    retryJournalLoad,
    journalLoadInterrupted,
    dismissJournalLoadInterrupted: () => setJournalLoadInterrupted(false),
    canExportJournal,
    journalSessions,
    journalTags,
    journalDrawerOpen,
    setJournalDrawerOpen,
    saveDialogSession,
    setSaveDialogSession,
    activeJournalTagId,
    setActiveJournalTagId,
    handleSave,
    handleCreateJournalTag,
    handleUpdateJournalTag,
    handleDeleteJournalTag,
    handleSessionTagChange,
    handleLoadSession,
    handleRenameSession,
    handleDeleteSession,
    handleDownloadSessionById,
    handleExportJournal,
    exportParts,
    closeExportParts: () => setExportParts(null),
    handleExportPart,
    handleImportJournal,
    handleClearAllSessions,
  };
}

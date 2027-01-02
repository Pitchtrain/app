import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Button } from "~/components/ui/button";
import { JournalExportPartsDialog } from "~/components/JournalExportPartsDialog";
import { JournalLoadErrorBanner } from "~/components/JournalLoadErrorBanner";
import { useJournalLibrary } from "~/features/home/hooks/useJournalLibrary";
import { useLocale } from "~/hooks/useLocale";
import { isJitBlocked } from "~/lib/jit";
import { loadPracticeSettings } from "~/practice";
import { loadReadingSettings } from "~/reading";

const noop = () => {};
const subscribe = () => noop;

/** Replaces its children when the browser runs JavaScript without JIT. */
export function JitGate({ children }: { children: ReactNode }) {
  // The server snapshot keeps prerendered pages and hydration unblocked.
  const blocked = useSyncExternalStore(subscribe, isJitBlocked, () => false);
  return blocked ? <JitRequiredNotice /> : children;
}

function JitRequiredNotice() {
  const { t } = useTranslation();
  const { localePath } = useLocale();
  const [readingSettings, setReadingSettings] = useState(loadReadingSettings);
  const [practiceSettings, setPracticeSettings] =
    useState(loadPracticeSettings);
  const journal = useJournalLibrary({
    t,
    recordingSession: null,
    activeSessionId: null,
    setActiveSessionId: noop,
    loadSavedSession: noop,
    readingSettings,
    setReadingSettings,
    practiceSettings,
    setPracticeSettings,
  });

  return (
    <main className="min-h-dvh bg-canvas text-ink">
      <div className="mx-auto max-w-xl space-y-4 px-5 pt-[calc(2rem+var(--top-chrome-offset))] pb-[calc(2rem+env(safe-area-inset-bottom))]">
        <h1 className="text-xl font-semibold tracking-tight">
          {t("jit.title")}
        </h1>
        <p className="text-slate-700">{t("jit.body")}</p>
        <p className="text-slate-700">{t("jit.searchIntro")}</p>
        <ul className="list-disc space-y-1 pl-5 text-slate-700 select-text">
          <li>{t("jit.search1")}</li>
          <li>{t("jit.search2")}</li>
          <li>{t("jit.search3")}</li>
        </ul>
        <p className="text-slate-700">{t("jit.afterwards")}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => window.location.reload()}>
            {t("jit.recheck")}
          </Button>
          {journal.canExportJournal ? (
            <Button
              size="lg"
              variant="outline"
              onClick={() => void journal.handleExportJournal()}
            >
              {t("journal.exportJournal")}
            </Button>
          ) : null}
        </div>
        {journal.journalLoadFailed ? (
          <JournalLoadErrorBanner
            blocked={journal.journalUpgradeBlocked}
            onRetry={journal.retryJournalLoad}
          />
        ) : null}
        <nav className="flex gap-4 text-sm text-slate-600 underline underline-offset-4">
          <Link to={localePath("/about")}>{t("routes.about.heading")}</Link>
          <Link to={localePath("/privacy")}>{t("routes.privacy.heading")}</Link>
          <Link to={localePath("/imprint")}>{t("routes.imprint.heading")}</Link>
        </nav>
      </div>
      <JournalExportPartsDialog
        parts={journal.exportParts}
        onClose={journal.closeExportParts}
        onExportPart={journal.handleExportPart}
      />
    </main>
  );
}

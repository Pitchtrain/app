import { TriangleAlertIcon, XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "~/components/ui/button";

export function JournalLoadErrorBanner({
  blocked,
  onRetry,
}: {
  /** A storage upgrade waits for other tabs to close. */
  blocked: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      role="alert"
      className="mx-3 mb-2 flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <TriangleAlertIcon className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {t(blocked ? "journal.upgradeBlocked" : "journal.couldNotLoad")}
        </p>
        <p className="text-xs">
          {t(blocked ? "journal.upgradeBlockedHint" : "journal.loadFailedHint")}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={onRetry}>
        {t("journal.retryLoad")}
      </Button>
    </div>
  );
}

/** The previous load never finished, most likely because iOS killed the page. */
export function JournalLoadInterruptedBanner({
  onDismiss,
}: {
  onDismiss: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      role="status"
      className="mx-3 mb-2 flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
    >
      <TriangleAlertIcon className="size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t("journal.loadInterrupted")}</p>
        <p className="text-xs">{t("journal.loadInterruptedHint")}</p>
      </div>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={t("journal.dismissWarning")}
        onClick={onDismiss}
      >
        <XIcon className="size-4" />
      </Button>
    </div>
  );
}

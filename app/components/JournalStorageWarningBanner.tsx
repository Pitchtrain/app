import { HardDriveIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "~/components/ui/button";
import type { StorageWarning } from "~/journal/storage";
import { formatBytes } from "~/lib/format";

export function JournalStorageWarningBanner({
  warning,
  journalBytes,
  canExport,
  onExport,
  onDismiss,
}: {
  warning: StorageWarning;
  journalBytes: number;
  canExport: boolean;
  onExport: () => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const hard = warning === "hard";

  return (
    <div
      role={hard ? "alert" : "status"}
      className={
        hard
          ? "mx-3 mb-2 flex items-center gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900"
          : "mx-3 mb-2 flex items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
      }
    >
      {hard ? (
        <TriangleAlertIcon className="size-4 shrink-0" />
      ) : (
        <HardDriveIcon className="size-4 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {hard
            ? t("journal.storageHardTitle")
            : t("journal.storageSoftTitle", {
                size: formatBytes(journalBytes),
              })}
        </p>
        <p className="text-xs">
          {hard ? t("journal.storageHardHint") : t("journal.storageSoftHint")}
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={!canExport}
        onClick={onExport}
      >
        {t("journal.exportJournal")}
      </Button>
      {hard ? null : (
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t("journal.dismissWarning")}
          onClick={onDismiss}
        >
          <XIcon className="size-4" />
        </Button>
      )}
    </div>
  );
}

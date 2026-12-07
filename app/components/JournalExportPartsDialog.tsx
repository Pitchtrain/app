import { useState } from "react";
import { Loader2Icon, ShareIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { JournalPart } from "~/journal/parts";
import { formatBytes } from "~/lib/format";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";

/** Shares a built Part on a fresh tap; returns itself again if that tap was still too late. */
export type PendingShare = () => Promise<PendingShare | null>;

type Props = {
  parts: JournalPart[] | null;
  onClose: () => void;
  /** Resolves to a Share action when the Part is built but the tap that started it has expired. */
  onExportPart: (index: number) => Promise<PendingShare | null>;
};

export function JournalExportPartsDialog({
  parts,
  onClose,
  onExportPart,
}: Props) {
  const { t } = useTranslation();
  const [busyIndex, setBusyIndex] = useState<number | null>(null);
  // Holds one built Part at most, so peak memory stays at one Part's size.
  const [ready, setReady] = useState<{
    index: number;
    share: PendingShare;
  } | null>(null);
  const totalBytes = parts?.reduce((sum, part) => sum + part.sizeBytes, 0) ?? 0;

  async function exportPart(index: number) {
    // Shares the built Part straight from this tap, or builds it first.
    const run =
      ready?.index === index ? ready.share : () => onExportPart(index);
    setReady(null);
    setBusyIndex(index);
    try {
      const share = await run();
      setReady(share ? { index, share } : null);
    } finally {
      setBusyIndex(null);
    }
  }

  function close() {
    setReady(null);
    onClose();
  }

  return (
    <Dialog
      open={parts != null}
      onOpenChange={(next) => {
        if (!next && busyIndex == null) close();
      }}
    >
      <DialogContent className="sm:w-[min(92vw,28rem)]">
        <DialogHeader>
          <DialogTitle>{t("journal.partsDialogTitle")}</DialogTitle>
          <DialogDescription>
            {t("journal.partsDialogDescription", {
              size: formatBytes(totalBytes),
            })}
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto px-6">
          {parts?.map((part, index) => (
            <li
              key={part.sessionIds[0]}
              className="flex items-center justify-between gap-3 rounded-md border border-slate-200 px-3 py-2"
            >
              <div className="min-w-0 text-sm">
                <div className="font-semibold text-slate-800">
                  {t("journal.partLabel", {
                    index: index + 1,
                    count: parts.length,
                  })}
                </div>
                <div className="text-xs text-slate-500">
                  {formatDateRange(part.firstCreatedAt, part.lastCreatedAt)}
                  {" · "}
                  {t("journal.partSessions", {
                    count: part.sessionIds.length,
                  })}
                  {" · "}
                  {formatBytes(part.sizeBytes)}
                </div>
                {ready?.index === index && (
                  <div className="text-xs font-semibold text-slate-700">
                    {t("journal.fileReady")}
                  </div>
                )}
              </div>
              <Button
                variant={ready?.index === index ? "default" : "outline"}
                className="shrink-0 rounded-full"
                disabled={busyIndex != null}
                onClick={() => void exportPart(index)}
              >
                {busyIndex === index ? (
                  <Loader2Icon className="animate-spin" />
                ) : (
                  <ShareIcon />
                )}
                {t("journal.share")}
              </Button>
            </li>
          ))}
        </ul>
        <DialogFooter className="sm:flex-row sm:justify-end">
          <Button
            size="lg"
            className="h-14 rounded-full text-base font-semibold"
            disabled={busyIndex != null}
            onClick={close}
          >
            {t("common.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function formatDateRange(from: number, to: number) {
  const format = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  const first = format(from);
  const last = format(to);
  return first === last ? first : `${first} – ${last}`;
}

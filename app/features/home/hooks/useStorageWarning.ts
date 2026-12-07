import { useEffect, useState } from "react";
import {
  getStorageWarning,
  loadWarningDismissedAt,
  readStorageEstimate,
  saveWarningDismissedAt,
  type StorageUsage,
} from "~/journal/storage";

/** Soft and hard storage warnings for a Journal of `journalBytes`, while `active`. */
export function useStorageWarning(journalBytes: number, active: boolean) {
  const [estimate, setEstimate] = useState<StorageUsage | null>(null);
  const [dismissedAtBytes, setDismissedAtBytes] = useState<number | null>(null);

  useEffect(() => {
    setDismissedAtBytes(loadWarningDismissedAt());
  }, []);

  // Re-read the quota whenever the Journal changes size.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void readStorageEstimate().then((next) => {
      if (!cancelled) setEstimate(next);
    });
    return () => {
      cancelled = true;
    };
  }, [active, journalBytes]);

  const warning = active
    ? getStorageWarning({ journalBytes, estimate, dismissedAtBytes })
    : null;

  function dismiss() {
    saveWarningDismissedAt(journalBytes);
    setDismissedAtBytes(journalBytes);
  }

  return { warning, dismiss };
}

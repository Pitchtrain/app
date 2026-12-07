import { detectPlatform } from "~/lib/platform";
import { STORAGE_KEYS } from "~/lib/storageKeys";

type FlagStore = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): Partial<StorageManager> | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.storage;
}

function browserFlags(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export type StoragePersistence = "persistent" | "best-effort" | "unsupported";

/** Firefox outside iOS shows a permission prompt for persist(); other browsers decide silently. */
function browserPromptsForPersistence(): boolean {
  const platform = detectPlatform();
  return platform === "desktop-firefox" || platform === "android-firefox";
}

/**
 * Makes sure WebKit and others do not evict the Journal. Silent browsers are asked
 * on every call until they grant it (Safari is likelier to once the app is installed).
 * A prompting browser is asked once, ever, and only when a Session is saved.
 */
export async function ensurePersistentStorage(
  { onSave = false }: { onSave?: boolean } = {},
  storage: Partial<StorageManager> | undefined = browserStorage(),
  flags: FlagStore | undefined = browserFlags(),
  prompts: boolean = browserPromptsForPersistence(),
): Promise<StoragePersistence> {
  if (
    typeof storage?.persisted !== "function" ||
    typeof storage.persist !== "function"
  ) {
    return "unsupported";
  }
  try {
    if (await storage.persisted()) return "persistent";
    if (prompts) {
      if (!onSave || flags?.getItem(STORAGE_KEYS.storagePersistRequested)) {
        return "best-effort";
      }
      flags?.setItem(STORAGE_KEYS.storagePersistRequested, "1");
    }
    return (await storage.persist()) ? "persistent" : "best-effort";
  } catch {
    return "best-effort";
  }
}

const MB = 1024 * 1024;

/** Above this Journal size, suggest a backup (iOS pages die at roughly 1.5–3 GB). */
export const SOFT_WARNING_BYTES = 300 * MB;
/** A dismissed soft warning returns once the Journal has grown by this much. */
export const SOFT_WARNING_REGROWTH_BYTES = 100 * MB;
/** Above this share of the browser's quota, warn that storage is nearly full. */
export const HARD_WARNING_QUOTA_RATIO = 0.8;

export type StorageWarning = "soft" | "hard";

export type StorageUsage = { usage: number; quota: number };

export function getStorageWarning({
  journalBytes,
  estimate,
  dismissedAtBytes = null,
}: {
  journalBytes: number;
  estimate: StorageUsage | null;
  dismissedAtBytes?: number | null;
}): StorageWarning | null {
  if (estimate && estimate.usage > estimate.quota * HARD_WARNING_QUOTA_RATIO) {
    return "hard";
  }
  if (journalBytes <= SOFT_WARNING_BYTES) return null;
  if (
    dismissedAtBytes != null &&
    journalBytes < dismissedAtBytes + SOFT_WARNING_REGROWTH_BYTES
  ) {
    return null;
  }
  return "soft";
}

/** The browser's usage and quota, or null where it cannot tell (before iOS 17). */
export async function readStorageEstimate(
  storage: Partial<StorageManager> | undefined = browserStorage(),
): Promise<StorageUsage | null> {
  if (typeof storage?.estimate !== "function") return null;
  try {
    const { usage, quota } = await storage.estimate();
    if (typeof usage !== "number" || typeof quota !== "number" || quota <= 0) {
      return null;
    }
    return { usage, quota };
  } catch {
    return null;
  }
}

/** Journal size at which the soft warning was last dismissed. */
export function loadWarningDismissedAt(
  flags: FlagStore | undefined = browserFlags(),
): number | null {
  try {
    const value = Number(
      flags?.getItem(STORAGE_KEYS.storageWarningDismissedAt) ?? NaN,
    );
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveWarningDismissedAt(
  journalBytes: number,
  flags: FlagStore | undefined = browserFlags(),
) {
  try {
    flags?.setItem(
      STORAGE_KEYS.storageWarningDismissedAt,
      String(journalBytes),
    );
  } catch {
    // Without storage the warning just returns next visit.
  }
}

type MarkerStore = FlagStore & Pick<Storage, "removeItem">;

/**
 * Marks a Journal load as started. Returns true when the previous load never
 * finished: iOS killing the page under memory pressure throws no error.
 */
export function beginJournalLoad(
  flags: MarkerStore | undefined = browserFlags(),
): boolean {
  try {
    const interrupted = flags?.getItem(STORAGE_KEYS.journalLoadStarted) != null;
    flags?.setItem(STORAGE_KEYS.journalLoadStarted, "1");
    return interrupted;
  } catch {
    return false;
  }
}

/** Clears the marker once a load finished, whether it succeeded or failed. */
export function endJournalLoad(
  flags: MarkerStore | undefined = browserFlags(),
) {
  try {
    flags?.removeItem(STORAGE_KEYS.journalLoadStarted);
  } catch {
    // Without storage no interrupted load can be detected.
  }
}

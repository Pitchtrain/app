import { STORAGE_KEYS } from "~/lib/storageKeys";

type FlagStore = Pick<Storage, "getItem" | "setItem">;

function browserStorage(): Partial<StorageManager> | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.storage;
}

function browserFlags(): FlagStore | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** Asks once, ever, for persistent storage so WebKit does not evict the Journal. */
export async function requestPersistentStorage(
  storage: Partial<StorageManager> | undefined = browserStorage(),
  flags: FlagStore | undefined = browserFlags(),
): Promise<void> {
  if (typeof storage?.persist !== "function") return;
  try {
    if (flags?.getItem(STORAGE_KEYS.storagePersistRequested)) return;
    flags?.setItem(STORAGE_KEYS.storagePersistRequested, "1");
    await storage.persist();
  } catch {
    // Not granting persistence is fine; the Journal still works.
  }
}

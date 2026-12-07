import { describe, expect, it, vi } from "vitest";
import {
  beginJournalLoad,
  endJournalLoad,
  getStorageWarning,
  loadWarningDismissedAt,
  readStorageEstimate,
  ensurePersistentStorage,
  saveWarningDismissedAt,
} from "./storage";

const MB = 1024 * 1024;

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("ensurePersistentStorage", () => {
  const granted = () => vi.fn().mockResolvedValue(true);
  const notYet = () => vi.fn().mockResolvedValue(false);

  it("reports persistent without asking again", async () => {
    const persist = granted();
    const state = await ensurePersistentStorage(
      {},
      { persisted: granted(), persist },
      memoryStore(),
      false,
    );
    expect(state).toBe("persistent");
    expect(persist).not.toHaveBeenCalled();
  });

  it("asks again on every call where the browser decides silently", async () => {
    const persist = notYet();
    const storage = { persisted: notYet(), persist };
    const flags = memoryStore();
    await ensurePersistentStorage({}, storage, flags, false);
    const state = await ensurePersistentStorage({}, storage, flags, false);
    expect(persist).toHaveBeenCalledTimes(2);
    expect(state).toBe("best-effort");
  });

  it("returns persistent when the request is granted", async () => {
    const state = await ensurePersistentStorage(
      {},
      { persisted: notYet(), persist: granted() },
      memoryStore(),
      false,
    );
    expect(state).toBe("persistent");
  });

  it("asks a prompting browser only on save, and only once", async () => {
    const persist = notYet();
    const storage = { persisted: notYet(), persist };
    const flags = memoryStore();
    await ensurePersistentStorage({}, storage, flags, true);
    expect(persist).not.toHaveBeenCalled();
    await ensurePersistentStorage({ onSave: true }, storage, flags, true);
    await ensurePersistentStorage({ onSave: true }, storage, flags, true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("reports unsupported where the API is missing", async () => {
    expect(
      await ensurePersistentStorage({}, undefined, memoryStore(), false),
    ).toBe("unsupported");
    expect(await ensurePersistentStorage({}, {}, memoryStore(), false)).toBe(
      "unsupported",
    );
  });

  it("treats a rejected request as best effort", async () => {
    const state = await ensurePersistentStorage(
      {},
      {
        persisted: notYet(),
        persist: vi.fn().mockRejectedValue(new Error("denied")),
      },
      memoryStore(),
      false,
    );
    expect(state).toBe("best-effort");
  });
});

describe("getStorageWarning", () => {
  it("shows nothing at or below 300 MB", () => {
    expect(
      getStorageWarning({ journalBytes: 300 * MB, estimate: null }),
    ).toBeNull();
  });

  it("shows the soft warning above 300 MB", () => {
    expect(getStorageWarning({ journalBytes: 301 * MB, estimate: null })).toBe(
      "soft",
    );
  });

  it("keeps a dismissed soft warning hidden until the Journal grows by 100 MB", () => {
    const dismissedAtBytes = 320 * MB;
    expect(
      getStorageWarning({
        journalBytes: 419 * MB,
        estimate: null,
        dismissedAtBytes,
      }),
    ).toBeNull();
    expect(
      getStorageWarning({
        journalBytes: 420 * MB,
        estimate: null,
        dismissedAtBytes,
      }),
    ).toBe("soft");
  });

  it("shows the hard warning above 80% of the quota, even after dismissal", () => {
    expect(
      getStorageWarning({
        journalBytes: 10 * MB,
        estimate: { usage: 801, quota: 1000 },
        dismissedAtBytes: 10 * MB,
      }),
    ).toBe("hard");
    expect(
      getStorageWarning({
        journalBytes: 10 * MB,
        estimate: { usage: 800, quota: 1000 },
      }),
    ).toBeNull();
  });
});

describe("readStorageEstimate", () => {
  it("returns usage and quota from the browser", async () => {
    const estimate = vi.fn().mockResolvedValue({ usage: 5, quota: 10 });
    await expect(readStorageEstimate({ estimate })).resolves.toEqual({
      usage: 5,
      quota: 10,
    });
  });

  it("returns null where estimates are unavailable", async () => {
    await expect(readStorageEstimate(undefined)).resolves.toBeNull();
    await expect(readStorageEstimate({})).resolves.toBeNull();
    await expect(
      readStorageEstimate({ estimate: vi.fn().mockResolvedValue({}) }),
    ).resolves.toBeNull();
    await expect(
      readStorageEstimate({
        estimate: vi.fn().mockResolvedValue({ usage: 5, quota: 0 }),
      }),
    ).resolves.toBeNull();
    await expect(
      readStorageEstimate({
        estimate: vi.fn().mockRejectedValue(new Error("nope")),
      }),
    ).resolves.toBeNull();
  });
});

describe("warning dismissal", () => {
  it("remembers the Journal size it was dismissed at", () => {
    const store = memoryStore();
    expect(loadWarningDismissedAt(store)).toBeNull();
    saveWarningDismissedAt(350 * MB, store);
    expect(loadWarningDismissedAt(store)).toBe(350 * MB);
  });

  it("ignores a malformed stored value", () => {
    const store = memoryStore();
    store.setItem("pitchtrain:storage-warning-dismissed-at", "soon");
    expect(loadWarningDismissedAt(store)).toBeNull();
  });
});

describe("Journal load marker", () => {
  function store() {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    };
  }

  it("reports nothing on the first load", () => {
    expect(beginJournalLoad(store())).toBe(false);
  });

  it("reports an interrupted load when the previous one never finished", () => {
    const flags = store();
    beginJournalLoad(flags);

    expect(beginJournalLoad(flags)).toBe(true);
  });

  it("reports nothing after the previous load finished", () => {
    const flags = store();
    beginJournalLoad(flags);
    endJournalLoad(flags);

    expect(beginJournalLoad(flags)).toBe(false);
  });

  it("reports nothing without storage", () => {
    expect(beginJournalLoad(undefined)).toBe(false);
    expect(() => endJournalLoad(undefined)).not.toThrow();
  });
});

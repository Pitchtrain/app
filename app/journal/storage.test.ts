import { describe, expect, it, vi } from "vitest";
import { requestPersistentStorage } from "./storage";

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("requestPersistentStorage", () => {
  it("asks the browser to persist storage only once", async () => {
    const persist = vi.fn().mockResolvedValue(true);
    const store = memoryStore();

    await requestPersistentStorage({ persist }, store);
    await requestPersistentStorage({ persist }, store);

    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("is skipped silently where the API is missing", async () => {
    await expect(
      requestPersistentStorage(undefined, memoryStore()),
    ).resolves.toBeUndefined();
    await expect(
      requestPersistentStorage({}, memoryStore()),
    ).resolves.toBeUndefined();
  });

  it("swallows a rejected request", async () => {
    const persist = vi.fn().mockRejectedValue(new Error("denied"));

    await expect(
      requestPersistentStorage({ persist }, memoryStore()),
    ).resolves.toBeUndefined();
  });
});

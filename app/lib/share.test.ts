import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverFile } from "./share";

const blob = new Blob(["zip"], { type: "application/zip" });

function stubDocument() {
  const anchor = { href: "", download: "", click: vi.fn() };
  vi.stubGlobal("document", {
    createElement: () => anchor,
    body: { appendChild: vi.fn(), removeChild: vi.fn() },
  });
  return anchor;
}

describe("deliverFile", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:1"),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("opens the share sheet when the browser can share the file", async () => {
    const anchor = stubDocument();
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { canShare: () => true, share });

    expect(await deliverFile(blob, "journal.zip", "ios-safari")).toBe("shared");
    const { files } = share.mock.calls[0][0] as { files: File[] };
    expect(files[0].name).toBe("journal.zip");
    expect(files[0].type).toBe("application/zip");
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it("reports a cancelled share sheet as cancelled, not as an error", async () => {
    stubDocument();
    const abort = new DOMException("Share canceled", "AbortError");
    vi.stubGlobal("navigator", {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(abort),
    });

    expect(await deliverFile(blob, "journal.zip", "ios-safari")).toBe(
      "cancelled",
    );
  });

  it("reports a share without a fresh tap as blocked", async () => {
    stubDocument();
    const blocked = new DOMException("No user gesture", "NotAllowedError");
    vi.stubGlobal("navigator", {
      canShare: () => true,
      share: vi.fn().mockRejectedValue(blocked),
    });

    expect(await deliverFile(blob, "journal.zip", "ios-safari")).toBe(
      "blocked",
    );
  });

  it("downloads and revokes the URL only after a delay when sharing files is not supported", async () => {
    const anchor = stubDocument();
    vi.stubGlobal("navigator", { canShare: () => false, share: vi.fn() });

    expect(await deliverFile(blob, "journal.zip", "ios-safari")).toBe(
      "downloaded",
    );
    expect(anchor.download).toBe("journal.zip");
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
  });

  it("downloads on desktop even when the browser can share the file", async () => {
    const anchor = stubDocument();
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { canShare: () => true, share });

    expect(await deliverFile(blob, "journal.zip", "desktop-safari")).toBe(
      "downloaded",
    );
    expect(share).not.toHaveBeenCalled();
    expect(anchor.click).toHaveBeenCalledOnce();
  });

  it("uses the share sheet on Android", async () => {
    stubDocument();
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { canShare: () => true, share });

    expect(await deliverFile(blob, "journal.zip", "android-chrome")).toBe(
      "shared",
    );
  });

  it("downloads when the browser has no share API", async () => {
    const anchor = stubDocument();
    vi.stubGlobal("navigator", {});

    expect(await deliverFile(blob, "journal.zip", "ios-safari")).toBe(
      "downloaded",
    );
    expect(anchor.click).toHaveBeenCalledOnce();
  });
});

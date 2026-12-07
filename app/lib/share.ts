import { detectPlatform, type Platform } from "./platform";

export type DeliveryResult = "shared" | "downloaded" | "cancelled" | "blocked";

// Long enough for slow browsers to start reading the file before the URL goes away.
const REVOKE_DELAY_MS = 60_000;

/**
 * Hands a file to the user: the share sheet ("Save to Files", AirDrop) on phones
 * whose browser can share it, otherwise a download (always on desktop).
 * "blocked" means the share sheet needs a fresh tap (the user gesture expired).
 */
export async function deliverFile(
  blob: Blob,
  filename: string,
  platform: Platform = detectPlatform(),
): Promise<DeliveryResult> {
  const file = new File([blob], filename, { type: blob.type });
  const isPhone =
    platform.startsWith("ios-") || platform.startsWith("android-");
  if (
    isPhone &&
    typeof navigator !== "undefined" &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file] });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled";
      }
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        return "blocked";
      }
      throw error;
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  return "downloaded";
}

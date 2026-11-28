import { MAX_SCREENSHOT_LONG_SIDE } from "@rkjh/shared";

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function captureScreenshot(windowId: number): Promise<{ blob: Blob; dataUrl: string } | null> {
  let dataUrl: string;
  try {
    dataUrl = await browser.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 80 });
  } catch (err) {
    console.warn("captureVisibleTab failed", err);
    return null;
  }
  const src = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(src);
  const scale = Math.min(1, MAX_SCREENSHOT_LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  let quality = 0.8;
  let blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  while (blob.size > 1_500_000 && quality > 0.4) {
    quality -= 0.15;
    blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  }
  const preview = URL.createObjectURL(blob);
  return { blob, dataUrl: preview };
}

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export interface ExtractProgress {
  phase: "read" | "parse" | "images" | "done";
  /** 0..1 للعملية كلها */
  fraction: number;
  message: string;
  pages?: number;
  images?: number;
}

export type ProgressFn = (p: ExtractProgress) => void;

/** قراءة الملف مع تقدم حقيقي (FileReader يرسل أحداث progress). */
export function readFileWithProgress(file: File, onFraction: (f: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable) onFraction(e.loaded / e.total);
    };
    reader.onerror = () => reject(reader.error ?? new Error("تعذرت قراءة الملف"));
    reader.onabort = () => reject(new DOMException("cancelled", "AbortError"));
    reader.onload = () => {
      onFraction(1);
      resolve(reader.result as ArrayBuffer);
    };
    signal?.addEventListener("abort", () => reader.abort(), { once: true });
    reader.readAsArrayBuffer(file);
  });
}

export function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("cancelled", "AbortError");
}

export async function downscaleDataUrl(src: string, maxSide = 320, quality = 0.82): Promise<{ url: string; width: number; height: number }> {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  await img.decode();
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { url: c.toDataURL("image/jpeg", quality), width: img.naturalWidth, height: img.naturalHeight };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} ك.ب`;
  return `${(n / 1024 / 1024).toFixed(2)} م.ب`;
}

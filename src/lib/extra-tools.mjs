import { detectOnBitmap, cropBitmap, fullCorners } from "./scan-crop.mjs";
import { pdfjs, vendorURL } from "./pdfjs-engine.mjs";
import { imagesToPdf, decodeImage } from "./pdf-tools.mjs";
export function parsePages(value, count) {
  const str = value.trim();
  if (!str || str.toLowerCase() === "all")
    return Array.from({ length: count }, (_, i) => i + 1);
  const out = [],
    seen = new Set();
  for (const item of str.split(",")) {
    const m = item.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new Error("Enter pages like 1, 3-5 or all.");
    const a = Number(m[1]),
      b = Number(m[2] ?? m[1]);
    if (a < 1 || b < a || b > count)
      throw new Error("Page numbers must be between 1 and " + count + ".");
    for (let i = a; i <= b; i++)
      if (!seen.has(i)) {
        out.push(i);
        seen.add(i);
      }
  }
  return out;
}
export async function splitPdf(lib, file, range, each, progress = () => {}) {
  const doc = await lib.PDFDocument.load(await file.arrayBuffer()),
    pages = parsePages(range, doc.getPageCount()),
    groups = each ? pages.map((n) => [n]) : [pages],
    result = [];
  for (let i = 0; i < groups.length; i++) {
    progress("Extracting " + (i + 1) + " of " + groups.length + "…");
    const output = await lib.PDFDocument.create();
    for (const p of await output.copyPages(
      doc,
      groups[i].map((n) => n - 1),
    ))
      output.addPage(p);
    result.push({
      name: each
        ? "page-" + String(groups[i][0]).padStart(3, "0") + ".pdf"
        : "selected-pages.pdf",
      bytes: await output.save(),
    });
  }
  return result;
}
export function pdfOptions(bytes) {
  return {
    data: new Uint8Array(bytes),
    cMapUrl: vendorURL + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: vendorURL + "standard_fonts/",
    wasmUrl: vendorURL + "wasm/",
    iccUrl: vendorURL + "iccs/",
  };
}
export async function pdfToJpg(file, range, dpi, quality, progress = () => {}) {
  const doc = await pdfjs.getDocument(pdfOptions(await file.arrayBuffer()))
      .promise,
    result = [];
  try {
    const pages = parsePages(range, doc.numPages);
    for (let i = 0; i < pages.length; i++) {
      progress("Rendering page " + (i + 1) + " of " + pages.length + "…");
      const page = await doc.getPage(pages[i]),
        vp = page.getViewport({ scale: dpi / 72 });
      if (
        vp.width * vp.height > 32000000 ||
        vp.width > 16384 ||
        vp.height > 16384
      )
        throw new Error(
          "Page is too large at this DPI. Choose a lower resolution.",
        );
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext("2d");
      await page.render({
        canvas,
        canvasContext: ctx,
        viewport: vp,
        background: "#ffffff",
      }).promise;
      const blob = await new Promise((resolve, reject) =>
        canvas.toBlob(
          (b) =>
            b ? resolve(b) : reject(new Error("JPEG conversion failed.")),
          "image/jpeg",
          quality,
        ),
      );
      result.push({
        name: "page-" + String(pages[i]).padStart(3, "0") + ".jpg",
        bytes: new Uint8Array(await blob.arrayBuffer()),
      });
      canvas.width = canvas.height = 1;
      page.cleanup();
    }
    return result;
  } finally {
    await doc.destroy();
  }
}
export function enhancePixels(data, mode) {
  if (mode === "color") return data;
  const hist = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
    );
    hist[gray]++;
    count++;
  }
  const percentile = (p) => {
    let t = 0;
    for (let i = 0; i < 256; i++) {
      t += hist[i];
      if (t >= count * p) return i;
    }
    return 255;
  };
  const low = percentile(0.02),
    high = percentile(0.98);
  if (high - low < 12 && mode !== "bw") return data;
  const spread = Math.max(12, high - low),
    clamp = (n) => Math.min(255, Math.max(0, n));
  let threshold = 160;
  if (mode === "bw") {
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let bg = 0,
      bs = 0,
      max = -1;
    for (let i = 0; i < 256; i++) {
      bg += hist[i];
      if (!bg || bg === count) continue;
      bs += i * hist[i];
      const variance =
        bg * (count - bg) * (bs / bg - (sum - bs) / (count - bg)) ** 2;
      if (variance > max) {
        max = variance;
        threshold = i;
      }
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (mode === "auto") {
      for (let j = 0; j < 3; j++)
        data[i + j] = clamp(((data[i + j] - low) * 255) / spread);
    } else {
      const v =
        mode === "bw"
          ? gray > threshold
            ? 255
            : 0
          : clamp(((gray - low) * 255) / spread);
      data[i] = data[i + 1] = data[i + 2] = v;
    }
  }
  return data;
}
export async function scanImage(
  file,
  { filter = "auto", rotate = 0, crop = 0, autoCrop = false, corners = null } = {},
) {
  const decoded = await decodeImage(file),
    bitmap = await createImageBitmap(
      new Blob([decoded.bytes], { type: "image/png" }),
    );
  try {
    const selected = corners || (autoCrop ? detectOnBitmap(bitmap) : null) || fullCorners();
    const isFull = selected.every((p,i) => p.every((v,j) => v === fullCorners()[i][j]));
    const source = isFull ? bitmap : cropBitmap(bitmap, selected);
    const x = Math.floor((source.width * crop) / 100),
      y = Math.floor((source.height * crop) / 100),
      w = source.width - 2 * x,
      h = source.height - 2 * y;
    const canvas = document.createElement("canvas");
    canvas.width = rotate % 180 ? h : w;
    canvas.height = rotate % 180 ? w : h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.drawImage(source, x, y, w, h, -w / 2, -h / 2, w, h);
    if (source !== bitmap) source.width = source.height = 1;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    enhancePixels(pixels.data, filter);
    ctx.putImageData(pixels, 0, 0);
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Unable to encode scan."))),
        "image/png",
      ),
    );
    return { bytes: new Uint8Array(await blob.arrayBuffer()) };
  } finally {
    bitmap.close();
  }
}
export function scansToPdf(lib, files, options, scanOptions, progress) {
  return imagesToPdf(
    lib,
    files,
    options,
    (f) => scanImage(f, { ...scanOptions, corners: scanOptions.cornersForFile?.(f) ?? null }),
    progress,
  );
}

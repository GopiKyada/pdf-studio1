import { parsePages, pdfOptions } from "./extra-tools.mjs";
import { pdfjs } from "./pdfjs-engine.mjs";

export async function rotatePdf(lib, file, range, angle, progress = () => {}) {
  if (![90, 180, 270].includes(angle)) throw new Error("Choose a valid rotation.");
  const doc = await lib.PDFDocument.load(await file.arrayBuffer());
  const pages = parsePages(range, doc.getPageCount());
  for (const n of pages) {
    const page = doc.getPage(n - 1);
    page.setRotation(lib.degrees(((page.getRotation().angle + angle) % 360 + 360) % 360));
    progress("Rotating page " + n + "…");
  }
  return doc.save();
}

export async function organizePdf(lib, file, range, progress = () => {}) {
  const doc = await lib.PDFDocument.load(await file.arrayBuffer());
  const order = parsePages(range, doc.getPageCount());
  if (!order.length) throw new Error("Select at least one page.");
  const out = await lib.PDFDocument.create();
  const pages = await out.copyPages(doc, order.map(n => n - 1));
  pages.forEach((page, i) => {
    out.addPage(page);
    progress("Adding page " + (i + 1) + " of " + pages.length + "…");
  });
  return out.save();
}

export async function watermarkPdf(lib, file, range, options, progress = () => {}) {
  const text = options.text.trim();
  if (!text || /[\r\n]/.test(text)) throw new Error("Enter a single line of watermark text.");
  const { opacity, size, angle } = options;
  if (!(opacity > 0 && opacity <= 1 && size > 0 && Number.isFinite(angle)))
    throw new Error("Choose valid watermark settings.");
  const doc = await lib.PDFDocument.load(await file.arrayBuffer());
  const font = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  try { font.encodeText(text); }
  catch { throw new Error("Use Latin characters supported by the built-in watermark font."); }
  const rad = angle * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const pages = parsePages(range, doc.getPageCount());
  for (const n of pages) {
    const page = doc.getPage(n - 1);
    const box = page.getCropBox();
    const width = font.widthOfTextAtSize(text, size);
    const height = font.heightAtSize(size);
    const fit = Math.min(1, box.width * .85 / (Math.abs(width * cos) + Math.abs(height * sin)),
      box.height * .85 / (Math.abs(width * sin) + Math.abs(height * cos)));
    const w = width * fit, h = height * fit;
    page.drawText(text, {
      x: box.x + box.width / 2 - (w * cos - h * sin) / 2,
      y: box.y + box.height / 2 - (w * sin + h * cos) / 2,
      font, size: size * fit, rotate: lib.degrees(angle),
      opacity, color: lib.rgb(.35, .35, .35),
    });
    progress("Watermarking page " + n + "…");
  }
  return doc.save();
}

export function textFromItems(items) {
  return items.map(item => typeof item.str === "string" ?
    item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
}

export async function extractText(file, range, progress = () => {}) {
  const loading = pdfjs.getDocument(pdfOptions(await file.arrayBuffer()));
  try {
    const doc = await loading.promise;
    const sections = [];
    let found = false;
    for (const n of parsePages(range, doc.numPages)) {
      progress("Reading page " + n + "…");
      const page = await doc.getPage(n);
      const text = textFromItems((await page.getTextContent()).items);
      if (text) found = true;
      sections.push("Page " + n + "\n" + (text || "[No selectable text]"));
      page.cleanup();
    }
    if (!found) throw new Error("No selectable text found. Scanned images require OCR.");
    return sections.join("\n\n") + "\n";
  } finally { await loading.destroy(); }
}

// Raster compression intentionally sacrifices selectable text and annotations.
// Render and release one canvas at a time to limit mobile memory use.
export async function compressPdf(lib, file, dpi, quality, progress = () => {}) {
  if (![96, 120, 150, 200].includes(dpi) || !(quality > 0 && quality <= 1))
    throw new Error("Choose valid compression settings.");
  const loading = pdfjs.getDocument(pdfOptions(await file.arrayBuffer()));
  try {
    const doc = await loading.promise;
    const out = await lib.PDFDocument.create();
    for (let n = 1; n <= doc.numPages; n++) {
      progress("Compressing page " + n + " of " + doc.numPages + "…");
      const page = await doc.getPage(n);
      const original = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: dpi / 72 });
      if (vp.width * vp.height > 16000000 || vp.width > 16384 || vp.height > 16384)
        throw new Error("Page is too large. Choose a lower resolution.");
      const canvas = document.createElement("canvas");
      try {
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas is unavailable.");
        await page.render({ canvas, canvasContext: ctx, viewport: vp, background: "#ffffff" }).promise;
        const jpeg = await new Promise((resolve, reject) => canvas.toBlob(
          b => b ? resolve(b) : reject(new Error("JPEG compression failed.")), "image/jpeg", quality));
        const image = await out.embedJpg(await jpeg.arrayBuffer());
        out.addPage([original.width, original.height]).drawImage(image, {
          x: 0, y: 0, width: original.width, height: original.height,
        });
      } finally {
        canvas.width = canvas.height = 1;
        page.cleanup();
      }
    }
    const bytes = await out.save();
    if (bytes.length >= file.size) throw new Error("This setting did not reduce file size. Try a lower DPI or quality; the original has not been changed.");
    return bytes;
  } finally { await loading.destroy(); }
}

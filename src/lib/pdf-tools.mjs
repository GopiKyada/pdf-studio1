// The two tools use the same bundled pdf-lib as the editor.
export const PAGE_SIZES = {
  a4: [595.28, 841.89],
  landscape: [841.89, 595.28],
  letter: [612, 792],
};
export function imagePageLayout(width, height, pageSize = "auto", margin = 0) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error("Invalid image dimensions.");
  if (!Number.isFinite(margin) || margin < 0 || margin > 72)
    throw new Error("Invalid margin.");
  const automatic = pageSize === "auto";
  if (!automatic && !PAGE_SIZES[pageSize])
    throw new Error("Invalid page size.");
  // At 96 dpi, 1 CSS pixel is 0.75 PDF points. Limit oversized pages without altering embedded pixels.
  const pixelScale = Math.min(
    0.75,
    (14400 - margin * 2) / Math.max(width, height),
  );
  const [pw, ph] = automatic
    ? [width * pixelScale + 2 * margin, height * pixelScale + 2 * margin]
    : PAGE_SIZES[pageSize];
  const scale = automatic
    ? pixelScale
    : Math.min((pw - 2 * margin) / width, (ph - 2 * margin) / height);
  const w = width * scale,
    h = height * scale;
  return {
    page: [pw, ph],
    image: { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h },
  };
}
export async function mergePdfFiles(lib, files, onProgress = () => {}) {
  if (files.length < 2) throw new Error("Select at least two PDF files.");
  const output = await lib.PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress("Reading PDF " + (i + 1) + " of " + files.length + "…");
    try {
      const doc = await lib.PDFDocument.load(await file.arrayBuffer());
      const pages = await output.copyPages(doc, doc.getPageIndices());
      if (!pages.length) throw new Error("The PDF has no pages.");
      for (const p of pages) output.addPage(p);
    } catch (e) {
      throw new Error('Cannot merge "' + file.name + '": ' + e.message);
    }
  }
  output.setTitle("Merged PDF");
  return output.save();
}
export async function imagesToPdf(
  lib,
  files,
  options,
  decode,
  onProgress = () => {},
) {
  if (!files.length) throw new Error("Select at least one image.");
  const output = await lib.PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress("Converting image " + (i + 1) + " of " + files.length + "…");
    try {
      const image = await decode(file);
      const embedded = image.format === "jpeg" ? await output.embedJpg(image.bytes) : await output.embedPng(image.bytes);
      const layout = imagePageLayout(
        embedded.width,
        embedded.height,
        options.pageSize,
        options.margin,
      );
      const page = output.addPage(layout.page);
      // Give transparent images a white page background.
      page.drawRectangle({
        x: 0,
        y: 0,
        width: layout.page[0],
        height: layout.page[1],
        color: lib.rgb(1, 1, 1),
      });
      page.drawImage(embedded, layout.image);
    } catch (e) {
      throw new Error('Cannot convert "' + file.name + '": ' + e.message);
    }
  }
  output.setTitle("Images to PDF");
  return output.save();
}
export async function decodeImage(file) {
  // Decode via the browser to support WebP/BMP as well as JPG/PNG, and respect photo orientation.
  let bitmap = null,
    url = null,
    image = null;
  try {
    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file, {
          imageOrientation: "from-image",
        });
        image = bitmap;
      } catch {}
    }
    if (!image) {
      url = URL.createObjectURL(file);
      image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () =>
          reject(
            new Error("Unsupported or invalid image. Try JPG, PNG or WebP."),
          );
        image.src = url;
      });
    }
    const width = image.width,
      height = image.height;
    if (
      !width ||
      !height ||
      width * height > 64000000 ||
      width > 16384 ||
      height > 16384
    )
      throw new Error(
        "Image is too large for safe browser conversion. Resize it and try again.",
      );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image rendering is unavailable.");
    ctx.drawImage(image, 0, 0, width, height);
    const png = await new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error("Could not render image.")),
        "image/png",
      ),
    );
    return { bytes: new Uint8Array(await png.arrayBuffer()) };
  } finally {
    bitmap?.close();
    if (url) URL.revokeObjectURL(url);
  }
}
export function pdfFilename(input, fallback) {
  const safe = input
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
    .replace(/\.pdf$/i, "")
    .replace(/[. ]+$/g, "");
  return (safe || fallback) + ".pdf";
}

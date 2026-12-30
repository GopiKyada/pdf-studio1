import { useEffect, useRef, useState } from "react";
import {
  mergePdfFiles,
  imagesToPdf,
  decodeImage,
  pdfFilename,
} from "../lib/pdf-tools.mjs";
import {
  scanImage,
  scansToPdf,
  splitPdf,
  pdfToJpg,
} from "../lib/extra-tools.mjs";
import { docxToPdf } from "../lib/docx-to-pdf.mjs";
import { makeZip } from "../lib/zip-utils.mjs";

const imageTypes =
  ".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp";
const pdfTypes = ".pdf,application/pdf";

const tools = {
  image: {
    title: "Image to PDF",
    description: "Convert one or more images into a PDF, one image per page.",
    accept: imageTypes,
    hint: "JPG, PNG, WebP or BMP",
    name: "images.pdf",
    minimum: 1,
    multiple: true,
    kind: "image",
  },
  merge: {
    title: "Merge PDFs",
    description:
      "Combine PDFs in your selected order without rasterizing pages.",
    accept: pdfTypes,
    hint: "PDF files",
    name: "merged.pdf",
    minimum: 2,
    multiple: true,
    kind: "pdf",
  },
  scan: {
    title: "Smart Scan",
    description: "Capture or upload photos, enhance them and export a PDF.",
    accept: imageTypes,
    hint: "JPG, PNG, WebP or BMP",
    name: "scanned-document.pdf",
    minimum: 1,
    multiple: true,
    kind: "image",
  },
  word: {
    title: "Word to PDF",
    description: "Convert a DOCX document in your browser.",
    accept:
      ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    hint: "DOCX files (not DOC)",
    name: "word-document.pdf",
    minimum: 1,
    multiple: false,
    kind: "docx",
  },
  jpg: {
    title: "PDF to JPG",
    description: "Export PDF pages as JPG images or a ZIP of multiple pages.",
    accept: pdfTypes,
    hint: "PDF file",
    name: "pdf-pages.jpg",
    minimum: 1,
    multiple: false,
    kind: "pdf",
  },
  split: {
    title: "Split PDF",
    description: "Extract selected pages into one PDF or separate PDFs.",
    accept: pdfTypes,
    hint: "PDF file",
    name: "split-pages.zip",
    minimum: 1,
    multiple: false,
    kind: "pdf",
  },
};

function download(bytes, filename, type) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), {
    href: url,
    download: filename,
  });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function fileSize(size) {
  return size >= 1048576
    ? (size / 1048576).toFixed(1) + " MB"
    : Math.max(1, Math.round(size / 1024)) + " KB";
}

function validFile(file, kind) {
  return (
    file.size > 0 &&
    (kind === "pdf"
      ? /\.pdf$/i.test(file.name) || file.type === "application/pdf"
      : kind === "docx"
        ? /\.docx$/i.test(file.name)
        : /\.(jpe?g|png|webp|bmp)$/i.test(file.name) ||
          /^image\/(jpeg|png|webp|bmp)$/i.test(file.type))
  );
}

function SelectField({ label, value, onChange, options, disabled }) {
  return (
    <div>
      <label>
        {label}
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        >
          {options.map(([key, text]) => (
            <option value={key} key={key}>
              {text}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export default function ToolsDialog({ mode, onClose, onImport }) {
  const config = tools[mode];
  const input = useRef(null);
  const camera = useRef(null);
  const previewRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
  const [name, setName] = useState(config.name);
  const [options, setOptions] = useState({
    pageSize: mode === "scan" ? "a4" : "auto",
    margin: mode === "scan" ? "18" : "0",
    filter: "auto",
    rotate: "0",
    crop: "0",
    pages: "all",
    dpi: "150",
    quality: "0.95",
    each: true,
  });

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  function message(text = "", kind = "") {
    setStatus({ text, kind });
  }
  function clearPreview() {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreview(null);
  }
  function invalidate() {
    setResult(null);
    clearPreview();
    message();
  }
  function update(key, value) {
    setOptions((old) => ({ ...old, [key]: value }));
    invalidate();
  }
  function addFiles(incoming) {
    if (busy) return;
    const all = Array.from(incoming);
    const accepted = all.filter((file) => validFile(file, config.kind));
    if (accepted.length) {
      setFiles((old) =>
        config.multiple ? [...old, ...accepted] : [accepted[0]],
      );
      invalidate();
    }
    if (all.length !== accepted.length)
      message("Unsupported or empty files were skipped.", "error");
    else if (!config.multiple && accepted.length > 1)
      message("Only the first file was selected.");
  }
  function move(index, offset) {
    setFiles((old) => {
      const next = [...old];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
    invalidate();
  }
  const scanOptions = () => ({
    filter: options.filter,
    rotate: Number(options.rotate),
    crop: Number(options.crop),
  });
  async function scanPreview() {
    setBusy(true);
    message("Preparing scan preview…");
    try {
      const data = await scanImage(files[0], scanOptions());
      clearPreview();
      const url = URL.createObjectURL(
        new Blob([data.bytes], { type: "image/png" }),
      );
      previewRef.current = url;
      setPreview(url);
      message("Preview ready.", "success");
    } catch (error) {
      message(error.message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function convert() {
    if (busy || files.length < config.minimum) return;
    setBusy(true);
    setResult(null);
    message("Starting…");
    try {
      const base = pdfFilename(
        name.replace(/\.(zip|jpe?g)$/i, ""),
        config.name.replace(/\.[^.]+$/, ""),
      ).replace(/\.pdf$/i, "");
      const lib = window.PDFLib;
      const progress = (text) => message(text);
      const pageOptions = {
        pageSize: options.pageSize,
        margin: Number(options.margin),
      };
      let bytes;
      switch (mode) {
        case "merge":
          bytes = await mergePdfFiles(lib, files, progress);
          break;
        case "image":
          bytes = await imagesToPdf(
            lib,
            files,
            pageOptions,
            decodeImage,
            progress,
          );
          break;
        case "scan":
          bytes = await scansToPdf(
            lib,
            files,
            pageOptions,
            scanOptions(),
            progress,
          );
          break;
        case "word":
          bytes = await docxToPdf(lib, files[0], progress);
          break;
        case "jpg": {
          const images = await pdfToJpg(
            files[0],
            options.pages,
            Number(options.dpi),
            Number(options.quality),
            progress,
          );
          if (images.length === 1)
            download(images[0].bytes, base + ".jpg", "image/jpeg");
          else download(makeZip(images), base + ".zip", "application/zip");
          message(
            images.length + " JPG image(s) created. Download started.",
            "success",
          );
          return;
        }
        case "split": {
          const parts = await splitPdf(
            lib,
            files[0],
            options.pages,
            options.each,
            progress,
          );
          if (options.each) {
            download(makeZip(parts), base + ".zip", "application/zip");
            message(
              parts.length + " PDF(s) created. Download started.",
              "success",
            );
            return;
          }
          bytes = parts[0].bytes;
          break;
        }
      }
      const filename = base + ".pdf";
      download(bytes, filename, "application/pdf");
      setResult({ bytes, name: filename });
      message(
        "PDF created. Download started. You can also import the result into the editor.",
        "success",
      );
    } catch (error) {
      console.error(error);
      message(error.message || "Unable to create output.", "error");
    } finally {
      setBusy(false);
    }
  }

  function importResult() {
    const file = new File([result.bytes], result.name, {
      type: "application/pdf",
    });
    onImport(file);
  }

  const field = (key, label, choices) => (
    <SelectField
      label={label}
      value={options[key]}
      options={choices}
      disabled={busy}
      onChange={(value) => update(key, value)}
    />
  );
  function stopDrag(e) {
    e.preventDefault();
    e.stopPropagation();
  }
  return (
    <section
      className="pdf-tools-dialog pdf-tools-page"
      aria-labelledby="pdfToolsTitle"
      onDragEnter={(e) => {
        stopDrag(e);
        if (!busy) setDragging(true);
      }}
      onDragOver={stopDrag}
      onDragLeave={(e) => {
        stopDrag(e);
        setDragging(false);
      }}
      onDrop={(e) => {
        stopDrag(e);
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      <div className="pdf-tools-heading">
        <div>
          <h2 id="pdfToolsTitle">{config.title}</h2>
          <p>{config.description}</p>
        </div>
        <button
          className="square"
          type="button"
          aria-label="Back to dashboard"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="pdf-tools-body">
        <input
          ref={input}
          type="file"
          accept={config.accept}
          multiple={config.multiple}
          hidden
          disabled={busy}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          className={"pdf-tools-drop" + (dragging ? " dragging" : "")}
          type="button"
          disabled={busy}
          onClick={() => input.current.click()}
        >
          <span className="pdf-tools-add">+</span>
          <strong>Choose files or drop them here</strong>
          <span>{config.hint}</span>
        </button>
        {mode === "scan" && (
          <div className="scan-camera">
            <input
              ref={camera}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => camera.current.click()}
            >
              Use camera / take photo
            </button>
          </div>
        )}
        <div className="pdf-tools-list-heading">
          <strong>
            {files.length} file{files.length !== 1 ? "s" : ""} selected
          </strong>
          <button
            className="link-button"
            disabled={busy || !files.length}
            onClick={() => {
              setFiles([]);
              invalidate();
            }}
          >
            Clear all
          </button>
        </div>
        <ul className="pdf-tools-list" aria-label="Files in output order">
          {files.map((file, index) => (
            <li className="pdf-tools-file" key={index + "-" + file.name}>
              <span className="pdf-tools-order">{index + 1}</span>
              <div className="pdf-tools-filename">
                {file.name}
                <small>{fileSize(file.size)}</small>
              </div>
              {config.multiple && (
                <>
                  <button
                    className="square"
                    aria-label={"Move " + file.name + " up"}
                    disabled={busy || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    ↑
                  </button>
                  <button
                    className="square"
                    aria-label={"Move " + file.name + " down"}
                    disabled={busy || index === files.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </button>
                </>
              )}
              <button
                className="square"
                aria-label={"Remove " + file.name}
                disabled={busy}
                onClick={() => {
                  setFiles((old) => old.filter((_, i) => i !== index));
                  invalidate();
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        {["image", "scan"].includes(mode) && (
          <div className="row-fields">
            {field("pageSize", "Page size", [
              ["auto", "Match image size"],
              ["a4", "A4 portrait"],
              ["landscape", "A4 landscape"],
              ["letter", "US Letter"],
            ])}
            {field("margin", "Page margin", [
              ["0", "None"],
              ["18", "Small"],
              ["36", "Medium"],
            ])}
          </div>
        )}
        {mode === "scan" && (
          <>
            <div className="row-fields">
              {field("filter", "Scan filter", [
                ["auto", "Auto enhance"],
                ["color", "Original color"],
                ["gray", "Grayscale"],
                ["bw", "Black and white"],
              ])}
              {field("rotate", "Rotate", [
                ["0", "No rotation"],
                ["90", "90° right"],
                ["180", "180°"],
                ["270", "90° left"],
              ])}
              {field("crop", "Trim edges", [
                ["0", "None"],
                ["2", "2%"],
                ["5", "5%"],
                ["10", "10%"],
              ])}
            </div>
            <button
              className="btn secondary scan-preview-btn"
              disabled={busy || !files.length}
              onClick={scanPreview}
            >
              Preview first scan
            </button>
            {preview && (
              <img
                className="scan-preview"
                alt="Enhanced first scan"
                src={preview}
              />
            )}
            <p className="tool-hint">
              Filters and rotation apply to all photos. OCR is not included.
            </p>
          </>
        )}
        {["jpg", "split"].includes(mode) && (
          <div>
            <label>
              Pages
              <input
                type="text"
                value={options.pages}
                disabled={busy}
                onChange={(e) => update("pages", e.target.value)}
                placeholder="all or 1,3-5"
              />
            </label>
            <p className="tool-hint">
              Enter all, a single page or a comma-separated range.
            </p>
          </div>
        )}
        {mode === "jpg" && (
          <div className="row-fields">
            {field("dpi", "Resolution", [
              ["150", "150 DPI"],
              ["300", "300 DPI (high)"],
              ["72", "72 DPI"],
            ])}
            {field("quality", "Quality", [
              ["0.95", "High"],
              ["0.8", "Medium"],
              ["0.6", "Small file"],
            ])}
          </div>
        )}
        {mode === "split" && (
          <label className="check">
            <input
              type="checkbox"
              checked={options.each}
              disabled={busy}
              onChange={(e) => update("each", e.target.checked)}
            />{" "}
            Create one PDF per selected page (ZIP)
          </label>
        )}
        {mode === "word" && (
          <p className="tool-hint word-note">
            Converts common Word text, headings, formatting, tables and inline
            images. Exact layout, complex elements and searchable text are not
            guaranteed.
          </p>
        )}
        <label>
          Output filename
          <input
            value={name}
            maxLength={180}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p
          role="status"
          aria-live="polite"
          className={"pdf-tools-status " + status.kind}
        >
          {status.text}
        </p>
      </div>
      <div className="pdf-tools-footer">
        <span>Files stay on your device.</span>
        {result && (
          <button
            className="btn secondary"
            disabled={busy}
            onClick={importResult}
          >
            Import result
          </button>
        )}
        <button
          className="btn primary"
          disabled={busy || files.length < config.minimum}
          onClick={convert}
        >
          {busy
            ? "Processing…"
            : mode === "merge"
              ? "Merge & download"
              : mode === "split"
                ? "Split & download"
                : "Convert & download"}
        </button>
      </div>
    </section>
  );
}

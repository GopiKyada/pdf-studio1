import ScanCropEditor from "./ScanCropEditor.jsx";
import { openScanBitmap, SCAN_DEFAULTS, SCAN_FILTERS } from "../lib/scan-image.mjs";
import { detectOnBitmapDetailed, fullCorners } from "../lib/scan-crop.mjs";
import { useRef, useState } from "react";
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
import { rotatePdf, organizePdf, watermarkPdf, compressPdf, extractText } from "../lib/new-tools.mjs";
import { docxToPdf } from "../lib/docx-to-pdf.mjs";
import { makeZip } from "../lib/zip-utils.mjs";

const imageTypes =
  ".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp";
const pdfTypes = ".pdf,application/pdf";

const pdfTool = (title, description, name) => ({
  title, description, name, accept: pdfTypes, hint: "PDF file",
  minimum: 1, multiple: false, kind: "pdf",
});

const tools = {
  rotate: pdfTool("Rotate PDF", "Rotate all or selected pages without rasterizing.", "rotated.pdf"),
  organize: pdfTool("Organize Pages", "Choose pages in the exact order you want to keep.", "organized.pdf"),
  watermark: pdfTool("Watermark PDF", "Add a semi-transparent text watermark.", "watermarked.pdf"),
  compress: pdfTool("Compress PDF", "Reduce file size by converting pages to JPEG images.", "compressed.pdf"),
  extract: pdfTool("Extract Text", "Save selectable PDF text as a plain-text file.", "extracted-text.txt"),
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
    description: "Turn document photos into straight, clean PDF pages with a full crop editor.",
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
  const [files, setFiles] = useState([]);
  const [scanSelection, setScanSelection] = useState(null);
  const [scanCrops, setScanCrops] = useState(new Map());
  const [scanDetections, setScanDetections] = useState(new Map());
  const [scanSettings, setScanSettings] = useState(new Map());
  const selectedScan = files.includes(scanSelection) ? scanSelection : files[0];
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [result, setResult] = useState(null);
  const [name, setName] = useState(config.name);
  const selectedSettings = scanSettings.get(selectedScan) || SCAN_DEFAULTS;
  const [options, setOptions] = useState({
    pageSize: mode === "scan" ? "a4" : "auto",
    margin: "0",
    filter: "auto",
    rotate: mode === "rotate" ? "90" : "0",
    watermarkText: "CONFIDENTIAL",
    watermarkSize: "48",
    opacity: "0.2",
    angle: "45",
    crop: "0",
    autoCrop: true,
    scanResolution: "4096",
    scanFormat: "png",
    scanQuality: "0.92",
    pages: "all",
    dpi: mode === "compress" ? "120" : "150",
    quality: mode === "compress" ? "0.65" : "0.95",
    each: true,
  });

  function message(text = "", kind = "") {
    setStatus({ text, kind });
  }
  function invalidate() {
    setResult(null);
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
    autoCrop: options.autoCrop,
    maxDimension: Number(options.scanResolution),
    format: options.scanFormat,
    quality: Number(options.scanQuality),
    cornersForFile: file => scanCrops.get(file) || (options.autoCrop && scanDetections.has(file)
      ? scanDetections.get(file)?.corners || fullCorners() : null),
    settingsForFile: file => scanSettings.get(file) || SCAN_DEFAULTS,
  });
  function changeScan(key,value) {
    if(!selectedScan)return;
    setScanSettings(old=>new Map(old).set(selectedScan,{...(old.get(selectedScan)||SCAN_DEFAULTS),[key]:value}));
    invalidate();
  }
  function applyScanSettings() {
    setScanSettings(new Map(files.map(file=>[file,{...selectedSettings}])));
    invalidate();message("Enhancements applied to all photos. Crop boundaries remain independent.","success");
  }
  async function detectBatch() {
    if(busy||!files.length)return;
    setBusy(true);invalidate();
    const pending=files.filter(f=>!scanCrops.has(f));
    const next=new Map(scanDetections);
    let detected=0,failed=0;
    try{
      for(let i=0;i<pending.length;i++){
        const file=pending[i];message("Detecting edges "+(i+1)+" of "+pending.length+"…");
        let bitmap;
        try{
          bitmap=await openScanBitmap(file);
          const result=detectOnBitmapDetailed(bitmap);next.set(file,result);
          if(result)detected++;
        }catch{failed++;}
        finally{bitmap?.close?.();}
      }
      setScanDetections(next);setOptions(old=>({...old,autoCrop:true}));
      message(detected+" boundaries detected. "+(pending.length-detected-failed)+" need manual review. "+(files.length-pending.length)+" custom crops preserved."+(failed?" "+failed+" photos could not be opened.":""),failed?"error":"success");
    }finally{setBusy(false);}
  }
  async function downloadScan() {
    if(!selectedScan||busy)return;
    setBusy(true);message("Preparing selected scan…");
    try{
      const config=scanOptions();
      const data=await scanImage(selectedScan,{...config,...selectedSettings,corners:config.cornersForFile(selectedScan)});
      const basename=selectedScan.name.replace(/\.[^.]+$/,"");
      download(data.bytes,basename+"-scan."+(data.format==="jpeg"?"jpg":"png"),data.type);
      message("Corrected image downloaded.", "success");
    }catch(error){message(error.message,"error");}
    finally{setBusy(false);}
  }
  async function convert() {
    if (busy || files.length < config.minimum) return;
    setBusy(true);
    setResult(null);
    message("Starting…");
    try {
      const base = pdfFilename(
        name.replace(/\.(zip|jpe?g|txt)$/i, ""),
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
        case "rotate":
          bytes = await rotatePdf(lib, files[0], options.pages, Number(options.rotate), progress);
          break;
        case "organize":
          bytes = await organizePdf(lib, files[0], options.pages, progress);
          break;
        case "watermark":
          bytes = await watermarkPdf(lib, files[0], options.pages, {
            text: options.watermarkText, size: Number(options.watermarkSize),
            opacity: Number(options.opacity), angle: Number(options.angle),
          }, progress);
          break;
        case "compress":
          bytes = await compressPdf(lib, files[0], Number(options.dpi), Number(options.quality), progress);
          break;
        case "extract": {
          const text = await extractText(files[0], options.pages, progress);
          download(text, base + ".txt", "text/plain;charset=utf-8");
          message("Text extracted. Download started.", "success");
          return;
        }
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
        mode === "compress" ? "Compressed from " + fileSize(files[0].size) + " to " + fileSize(bytes.length) + ". Download started." : "PDF created. Download started. You can also import the result into the editor.",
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
              setScanCrops(new Map());
              setScanDetections(new Map());
              setScanSettings(new Map());
              setScanSelection(null);
              invalidate();
            }}
          >
            Clear all
          </button>
        </div>
        <ul className="pdf-tools-list" aria-label="Files in output order">
          {files.map((file, index) => (
            <li className={"pdf-tools-file"+(mode==="scan"&&file===selectedScan?" scan-selected-file":"")} key={index + "-" + file.name}>
              <span className="pdf-tools-order">{index + 1}</span>
              {mode==="scan" ? <button type="button" className="scan-file-select" aria-pressed={file===selectedScan} disabled={busy} onClick={()=>{setScanSelection(file);invalidate();}}>
                <span>{file.name}</span><small>{fileSize(file.size)} · {scanCrops.has(file)?"Adjusted":scanDetections.has(file)?scanDetections.get(file)?"Detected":"Review crop":"Not reviewed"}</small>
              </button> : <div className="pdf-tools-filename">
                {file.name}
                <small>{fileSize(file.size)}</small>
              </div>}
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
                  for(const setter of [setScanCrops,setScanDetections,setScanSettings])setter(old=>{const next=new Map(old);next.delete(file);return next;});
                  invalidate();
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        {mode === "image" && (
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
            <div className="scan-batch-controls">
              <label className="check"><input type="checkbox" checked={options.autoCrop} disabled={busy}
                onChange={e=>update("autoCrop", e.target.checked)} /> Auto-crop unadjusted photos</label>
              <button type="button" className="btn secondary" disabled={busy||!files.length} onClick={detectBatch}>Detect all unadjusted pages</button>
            </div>
            {selectedScan && <>
              <div className="scan-page-navigation">
                <button type="button" className="btn secondary" disabled={busy||files.indexOf(selectedScan)===0} onClick={()=>{setScanSelection(files[files.indexOf(selectedScan)-1]);invalidate();}}>← Previous</button>
                <label>Page {files.indexOf(selectedScan)+1} of {files.length}
                  <select aria-label="Image to crop" value={files.indexOf(selectedScan)} disabled={busy} onChange={e=>{setScanSelection(files[Number(e.target.value)]);invalidate();}}>
                    {files.map((f,i)=><option key={i} value={i}>{i+1}. {f.name}</option>)}
                  </select>
                </label>
                <button type="button" className="btn secondary" disabled={busy||files.indexOf(selectedScan)===files.length-1} onClick={()=>{setScanSelection(files[files.indexOf(selectedScan)+1]);invalidate();}}>Next →</button>
              </div>
              <ScanCropEditor key={files.indexOf(selectedScan)+":"+selectedScan.name} file={selectedScan}
                corners={scanCrops.get(selectedScan)} autoCrop={options.autoCrop} disabled={busy} settings={selectedSettings}
                onDetection={detected=>setScanDetections(old=>new Map(old).set(selectedScan,detected))}
                onChange={points=>{setScanCrops(old=>new Map(old).set(selectedScan,points));invalidate();}} />
              <section className="scan-control-card" aria-label="Page enhancements">
                <div className="crop-heading"><strong>Page enhancements</strong><span>Page {files.indexOf(selectedScan)+1}</span></div>
                <div className="scan-filter-grid">
                  {SCAN_FILTERS.map(([value,label])=><button key={value} type="button" className={"scan-filter-choice"+(selectedSettings.filter===value?" active":"")} aria-pressed={selectedSettings.filter===value}
                    disabled={busy} onClick={()=>changeScan("filter",value)}>{label}</button>)}
                </div>
                <div className="scan-rotate-row">
                  <button type="button" className="btn secondary" disabled={busy} onClick={()=>changeScan("rotate",String((Number(selectedSettings.rotate)+270)%360))}>↶ Rotate left</button>
                  <button type="button" className="btn secondary" disabled={busy} onClick={()=>changeScan("rotate",String((Number(selectedSettings.rotate)+90)%360))}>↷ Rotate right</button>
                  <span>{selectedSettings.rotate}°</span>
                  <label className="check"><input type="checkbox" checked={selectedSettings.shadow} disabled={busy} onChange={e=>changeScan("shadow",e.target.checked)}/> Shadow removal</label>
                </div>
                <div className="scan-sliders">
                  {[
                    ["straighten","Fine straighten",-15,15,.5,"°"],["crop","Extra edge trim",0,15,.5,"%"],
                    ["brightness","Brightness",-50,50,1,""],["contrast","Contrast",-50,50,1,""],["sharpness","Sharpness",0,100,1,"%"]
                  ].map(([key,label,min,max,step,suffix])=><label key={key} className="scan-slider-label">
                    <span>{label}<output>{selectedSettings[key]}{suffix}</output></span>
                    <input type="range" min={min} max={max} step={step} value={selectedSettings[key]} disabled={busy} onChange={e=>changeScan(key,Number(e.target.value))}/>
                  </label>)}
                </div>
                <div className="crop-action-bar">
                  <button type="button" className="btn secondary" disabled={busy} onClick={()=>{setScanSettings(old=>new Map(old).set(selectedScan,{...SCAN_DEFAULTS}));invalidate();}}>Reset enhancements</button>
                  <button type="button" className="btn secondary" disabled={busy||files.length<2} onClick={applyScanSettings}>Apply enhancements to all</button>
                  <button type="button" className="btn secondary" disabled={busy} onClick={()=>{setScanCrops(old=>{const next=new Map(old);next.delete(selectedScan);return next;});setOptions(old=>({...old,autoCrop:true}));invalidate();}}>Use automatic crop again</button>
                </div>
              </section>
            </>}
            <section className="scan-control-card" aria-label="Scan export settings">
              <div className="crop-heading"><strong>Export settings</strong></div>
              <div className="row-fields">
                {field("pageSize", "PDF page size", [["auto","Match scan size"],["a4","A4 portrait"],["landscape","A4 landscape"],["letter","US Letter"]])}
                {field("margin", "PDF page margin", [["0","None"],["18","Small"],["36","Medium"]])}
                {field("scanResolution","Maximum scan resolution",[["1600","Compact · 1600 px"],["2400","Standard · 2400 px"],["4096","High · 4096 px"]])}
                {field("scanFormat","Image encoding",[["png","PNG · lossless"],["jpeg","JPEG · smaller PDF"]])}
                {options.scanFormat==="jpeg"&&field("scanQuality","JPEG quality",[["0.75","Compact"],["0.86","Balanced"],["0.92","High"]])}
              </div>
              {selectedScan&&<button type="button" className="btn secondary" disabled={busy} onClick={downloadScan}>Download selected scan as {options.scanFormat==="jpeg"?"JPG":"PNG"}</button>}
              <p className="tool-hint">Each page keeps its own crop and enhancements. Review the corrected preview; uncertain detections keep the original photo. Files are processed locally. Scans are image-based; OCR is not included.</p>
            </section>
          </>
        )}
        {["jpg", "split", "rotate", "organize", "watermark", "extract"].includes(mode) && (
          <div>
            <label>
              {mode === "organize" ? "Page order" : "Pages"}
              <input
                type="text"
                value={options.pages}
                disabled={busy}
                onChange={(e) => update("pages", e.target.value)}
                placeholder="all or 1,3-5"
              />
            </label>
            <p className="tool-hint">
              {mode === "organize" ? "Example: 3,1,5-7 keeps those pages in that order and removes the rest. Repeated numbers are included once." : "Enter all, a single page or a comma-separated range."}
            </p>
          </div>
        )}
        {mode === "rotate" && field("rotate", "Rotate pages", [
          ["90", "90° clockwise"], ["180", "180°"], ["270", "90° counterclockwise"],
        ])}
        {mode === "watermark" && (
          <>
            <label>Watermark text
              <input value={options.watermarkText} maxLength={120} disabled={busy}
                onChange={e => update("watermarkText", e.target.value)} />
            </label>
            <div className="row-fields">
              {field("watermarkSize", "Size", [["24", "24 pt"], ["48", "48 pt"], ["72", "72 pt"]])}
              {field("opacity", "Opacity", [["0.1", "10%"], ["0.2", "20%"], ["0.4", "40%"], ["0.7", "70%"]])}
              {field("angle", "Angle", [["0", "Horizontal"], ["45", "Diagonal"], ["-45", "Reverse diagonal"]])}
            </div>
            <p className="tool-hint">Original text stays intact. Watermark uses a built-in Latin-script font.</p>
          </>
        )}
        {mode === "compress" && (
          <>
            <div className="row-fields">
              {field("dpi", "Resolution", [["96", "96 DPI"], ["120", "120 DPI"], ["150", "150 DPI"], ["200", "200 DPI"]])}
              {field("quality", "JPEG quality", [["0.45", "Smaller"], ["0.65", "Balanced"], ["0.85", "Higher quality"]])}
            </div>
            <p className="tool-hint">Best for scanned PDFs. Compression flattens pages to images, so text selection, links, forms and editable layers are lost. Already optimized PDFs may not become smaller.</p>
          </>
        )}
        {mode === "extract" && <p className="tool-hint">Extracts existing selectable text. Images and scanned pages require OCR; complex layouts may have imperfect reading order.</p>}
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
                : ({ rotate: "Rotate", organize: "Organize", watermark: "Watermark", compress: "Compress", extract: "Extract text" }[mode] || "Convert") + " & download"}
        </button>
      </div>
    </section>
  );
}

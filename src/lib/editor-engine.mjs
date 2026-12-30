import { pdfjs, vendorURL } from "./pdfjs-engine.mjs";
import {
  captureText,
  collectFonts,
  buildFontInfo,
  identifyAppearance,
  encodeOriginal,
  canvasFont,
  fontCoverage,
} from "./appearance.mjs";
// The canvas/editor engine owns only the fixed editor DOM. React owns the
// surrounding components and tool dialogs. Mount once after their creation.
export function mountEditor(root, initialFile = null) {
  const listeners = new AbortController();
  const on = (target, name, handler) =>
    target.addEventListener(name, handler, { signal: listeners.signal });
  const $ = (id) => root.querySelector("#" + id),
    { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  let customFont = null,
    customFontSerial = 0;
  let pdf,
    originalBytes,
    filename = "Sample document.pdf",
    pageNo = 1,
    zoom = 1,
    fitScale = 1,
    changes = [],
    redoStack = [],
    selected = null,
    mode = "edit",
    allItems = [],
    base = null,
    pageSize = null,
    renderSeq = 0,
    loadSeq = 0,
    isSample = true,
    busy = false;
  const state = () => {
    $("undo").disabled = !changes.length || busy;
    $("redo").disabled = !redoStack.length || busy;
    $("download").disabled = !pdf || busy;
    $("prev").disabled = !pdf || pageNo <= 1;
    $("next").disabled = !pdf || pageNo >= pdf.numPages;
  };
  let toastTimer;
  function toast(msg) {
    $("toast").textContent = msg;
    $("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($("toast").hidden = true), 4200);
  }
  function notice(msg) {
    $("notice").textContent = msg;
  }
  function loading(on) {
    busy = on;
    $("paper").classList.toggle("loading", on);
    state();
  }
  function editFor(item) {
    return changes.findLast((c) => c.page === pageNo && c.id === item.id);
  }
  function readColor(ctx, x, y) {
    try {
      const d = ctx.getImageData(
        Math.max(0, Math.floor(x)),
        Math.max(0, Math.floor(y)),
        1,
        1,
      ).data;
      return (
        "#" +
        [...d]
          .slice(0, 3)
          .map((n) => n.toString(16).padStart(2, "0"))
          .join("")
      );
    } catch {
      return "#ffffff";
    }
  }
  function getOptions(bytes) {
    return {
      data: bytes.slice(),
      cMapUrl: vendorURL + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: vendorURL + "standard_fonts/",
      wasmUrl: vendorURL + "wasm/",
      iccUrl: vendorURL + "iccs/",
      enableXfa: false,
      fontExtraProperties: true,
    };
  }
  async function openPDF(bytes, name, sample = false) {
    if (listeners.signal.aborted) return;
    const run = ++loadSeq;
    loading(true);
    notice("Opening PDF…");
    try {
      const next = await pdfjs.getDocument(getOptions(bytes)).promise;
      if (run !== loadSeq || listeners.signal.aborted) {
        next.destroy();
        return;
      }
      const old = pdf;
      pdf = next;
      old?.destroy();
      originalBytes = bytes;
      filename = name;
      isSample = sample;
      pageNo = 1;
      zoom = 1;
      changes = [];
      redoStack = [];
      selected = null;
      mode = "edit";
      $("filename").textContent = name;
      $("fileState").textContent = sample ? "Sample" : "Loaded";
      $("pageCount").textContent = pdf.numPages;
      setMode("edit");
      renderChanges();
      loading(false);
      await renderPage();
      buildThumbs(run);
      toast(
        sample
          ? "Sample ready. Try selecting a line of text."
          : "PDF opened successfully.",
      );
    } catch (err) {
      console.error(err);
      loading(false);
      notice("Could not open this PDF. Try an unprotected PDF.");
      toast("Unable to open PDF: " + (err.message || "Unknown error"));
    }
  }
  async function renderPage() {
    if (!pdf) return;
    const seq = ++renderSeq;
    const current = pdf;
    const page = await current.getPage(pageNo);
    const vp = page.getViewport({ scale: 1 });
    const ratio = 2;
    const temp = document.createElement("canvas");
    const high = page.getViewport({ scale: ratio });
    temp.width = Math.ceil(high.width);
    temp.height = Math.ceil(high.height);
    const ctx = temp.getContext("2d", { willReadFrequently: true });
    const records = captureText(ctx, ratio);
    notice("Rendering page…");
    await page.render({
      canvasContext: ctx,
      canvas: temp,
      viewport: high,
      background: "#ffffff",
    }).promise;
    const content = await page.getTextContent();
    const fonts = await collectFonts(page, pdfjs.OPS);
    if (seq !== renderSeq || current !== pdf || listeners.signal.aborted)
      return;
    base = temp;
    pageSize = { w: vp.width, h: vp.height };
    allItems = content.items.flatMap((it, i) => {
      if (!it.str?.trim() || it.width <= 0) return [];
      const tr = pdfjs.Util.transform(vp.transform, it.transform),
        height = Math.hypot(tr[2], tr[3]),
        angle = Math.atan2(tr[1], tr[0]);
      if (Math.abs(angle) > 0.08) return [];
      const style = content.styles[it.fontName] || {},
        ascent = style.ascent ?? 0.8;
      const x = tr[4],
        baseline = tr[5],
        y = baseline - height * ascent;
      const family =
        style.fontFamily?.includes("serif") &&
        !style.fontFamily?.includes("sans-serif")
          ? "Times New Roman"
          : style.fontFamily?.includes("mono")
            ? "Courier New"
            : "Arial";
      const h = Math.max(height * 1.12, it.height || 0);
      let info = fonts.get(it.fontName);
      if (!info) {
        try {
          info = buildFontInfo(page.commonObjs.get(it.fontName));
        } catch {}
      }
      const appearance = identifyAppearance(
        ctx,
        records,
        info,
        it,
        x,
        y,
        baseline,
        it.width,
        h,
        height,
        ratio,
      );
      const original = encodeOriginal(appearance, it.str);
      let stretch = 1;
      if (appearance.family && original.encoded) {
        ctx.font = canvasFont(appearance, height);
        const measured = ctx.measureText(original.encoded[0]).width;
        if (measured > 0) stretch = it.width / measured;
      }
      return [
        {
          id: "t" + i,
          text: it.str,
          x,
          y,
          baseline,
          w: it.width,
          h,
          size: height,
          font: family,
          bg: appearance.bg,
          color: appearance.color,
          bold: appearance.weight !== "normal",
          appearance,
          stretch,
        },
      ];
    });
    fitScale = Math.min(
      1,
      Math.max(0.1, ($("stage").clientWidth - 52) / vp.width),
    );
    $("pageLabel").textContent = "Page " + pageNo + " of " + pdf.numPages;
    setSelection(null);
    draw();
    renderSearch();
    updateThumbSelection();
    state();
    notice(
      allItems.length
        ? "Click a text area to replace it, or add new text."
        : "No editable text detected. Use Add text to annotate this page.",
    );
  }
  function appliedFor(n) {
    const map = new Map();
    for (const c of changes) if (c.page === n) map.set(c.id, c);
    return [...map.values()].filter((c) => !c.reverted);
  }
  function paint(ctx, edits, scale = 1) {
    ctx.save();
    ctx.scale(scale, scale);
    for (const c of edits) {
      if (c.kind === "replace") {
        ctx.fillStyle = c.bg;
        ctx.fillRect(c.x - 0.8, c.y - 0.8, c.w + 1.6, c.h + 1.6);
      }
      ctx.font = c.preserved
        ? canvasFont(c.appearance, c.size)
        : (c.bold ? "bold " : "") + c.size + 'px "' + c.font + '"';
      ctx.fillStyle = c.color;
      ctx.textBaseline = "alphabetic";
      const lines = c.preserved ? c.encoded : c.text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        ctx.save();
        ctx.translate(c.x, c.baseline + i * c.size * 1.2);
        ctx.scale(c.preserved ? c.stretch || 1 : 1, 1);
        ctx.fillText(lines[i], 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  function draw() {
    if (!base || !pageSize) return;
    const canvas = $("canvas");
    canvas.width = base.width;
    canvas.height = base.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(base, 0, 0);
    paint(ctx, appliedFor(pageNo), 2);
    const scale = fitScale * zoom;
    $("paper").style.width = pageSize.w * scale + "px";
    $("paper").style.height = pageSize.h * scale + "px";
    $("zoomLabel").textContent = Math.round(zoom * 100) + "%";
    const container = $("overlays");
    container.replaceChildren();
    for (const it of allItems) {
      const ed = editFor(it);
      const target = document.createElement("button");
      target.className =
        "text-target" +
        (selected?.id === it.id ? " selected" : "") +
        (ed && !ed.reverted ? " edited" : "");
      target.title = ed && !ed.reverted ? ed.text : it.text;
      target.setAttribute("aria-label", "Edit " + target.title);
      Object.assign(target.style, {
        left: (it.x / pageSize.w) * 100 + "%",
        top: (it.y / pageSize.h) * 100 + "%",
        width: (Math.max(it.w, 4) / pageSize.w) * 100 + "%",
        height: (it.h / pageSize.h) * 100 + "%",
      });
      target.onclick = (e) => {
        e.stopPropagation();
        if (mode === "edit") setSelection({ ...it, kind: "replace" });
      };
      container.append(target);
    }
    for (const c of appliedFor(pageNo).filter((c) => c.kind === "add")) {
      const t = document.createElement("button");
      t.className =
        "text-target edited" + (selected?.id === c.id ? " selected" : "");
      t.title = c.text;
      t.setAttribute("aria-label", "Edit added text " + c.text);
      Object.assign(t.style, {
        left: (c.x / pageSize.w) * 100 + "%",
        top: ((c.baseline - c.size) / pageSize.h) * 100 + "%",
        width:
          (Math.min(
            pageSize.w - c.x,
            Math.max(30, c.text.length * c.size * 0.53),
          ) /
            pageSize.w) *
            100 +
          "%",
        height: ((c.size * 1.3) / pageSize.h) * 100 + "%",
      });
      t.onclick = (e) => {
        e.stopPropagation();
        if (mode === "edit") setSelection(c);
      };
      container.append(t);
    }
  }
  function setMode(m) {
    mode = m;
    $("selectMode").classList.toggle("active", m === "edit");
    $("addMode").classList.toggle("active", m === "add");
    $("stage").classList.toggle("adding", m === "add");
    $("modeTag").textContent = m === "add" ? "Add" : "Edit";
    setSelection(null);
    notice(
      m === "add"
        ? "Click anywhere on the page to place new text."
        : allItems.length
          ? "Click any highlighted text area to edit it."
          : "No searchable text detected. Use Add text.",
    );
  }
  function showAppearance(a, size) {
    $("detectedFont").textContent = a?.fontName || "Unknown original font";
    $("detectedSize").textContent = Number(size.toFixed(2)) + " pt";
    $("detectedColor").textContent = a?.color || "#202020";
    $("detectedSwatch").style.background = a?.color || "#202020";
    $("fontStatus").textContent = a?.custom
      ? "Matching font file loaded. Original size and color are retained."
      : a?.embedded
        ? "Using the PDF’s embedded font, original size and color."
        : a?.system
          ? "Using the font as rendered in this PDF. The original file does not embed its font."
          : "Original font is not fully accessible. Load the matching font file to edit without substitutions.";
  }
  function setSelection(item) {
    selected = item;
    customFont = null;
    $("fontError").hidden = true;
    $("editor").hidden = !item;
    $("emptyEditor").hidden = !!item;
    if (item) {
      const edit = editFor(item);
      const existing = edit && !edit.reverted ? edit : item;
      const preserve = item.kind === "replace";
      $("originalAppearance").hidden = !preserve;
      $("manualAppearance").hidden = preserve;
      $("original").textContent = item.kind === "add" ? "New text" : item.text;
      $("replace").value =
        item.kind === "add"
          ? existing.text || ""
          : (existing.text ?? item.text);
      if (preserve) {
        if (existing.appearance?.custom) customFont = existing.appearance;
        showAppearance(customFont || item.appearance, item.size);
      } else {
        $("size").value = Math.max(4, Math.min(150, existing.size || 12));
        $("font").value = existing.font || "Arial";
        $("color").value = existing.color || "#202020";
        $("bg").value = existing.bg || "#ffffff";
        $("bold").checked = !!existing.bold;
      }
      $("remove").hidden = !edit || edit.reverted;
    }
    draw();
  }
  $("fontUpload").onclick = () => $("fontFile").click();
  $("fontFile").onchange = async () => {
    const file = $("fontFile").files[0],
      item = selected;
    $("fontFile").value = "";
    if (!file || !item) return;
    try {
      const name = "UserFont" + ++customFontSerial;
      const bytes = await file.arrayBuffer();
      const coverage = fontCoverage(bytes);
      const face = new FontFace(name, bytes);
      await face.load();
      document.fonts.add(face);
      if (item !== selected) return;
      customFont = {
        ...item.appearance,
        coverage,
        custom: true,
        embedded: false,
        system: true,
        unsupported: false,
        family: '"' + name + '"',
        weight: "normal",
        italic: false,
        fontName: file.name,
      };
      showAppearance(customFont, item.size);
      $("fontError").hidden = true;
    } catch {
      $("fontError").textContent =
        "Unable to load this font. Choose a valid matching TTF or OTF font file.";
      $("fontError").hidden = false;
    }
  };
  $("overlays").onclick = (e) => {
    if (mode !== "add" || !pageSize) return;
    const r = $("overlays").getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * pageSize.w,
      baseline = ((e.clientY - r.top) / r.height) * pageSize.h;
    setSelection({
      kind: "add",
      id: "a" + Date.now(),
      text: "",
      x,
      baseline,
      y: baseline - 12,
      w: 0,
      h: 12,
      size: 12,
      font: "Arial",
      bg: "#ffffff",
    });
  };
  $("apply").onclick = () => {
    if (!selected) return;
    const text = $("replace").value;
    let c;
    if (selected.kind === "replace") {
      if (text === selected.text) {
        toast("No text change to apply.");
        return;
      }
      const a = customFont || selected.appearance;
      const missingCustom = customFont
        ? [
            ...new Set(
              [...text].filter(
                (ch) => ch !== "\n" && !customFont.coverage?.(ch),
              ),
            ),
          ]
        : [];
      const result = customFont
        ? {
            encoded: missingCustom.length ? null : text.split("\n"),
            missing: missingCustom,
          }
        : encodeOriginal(a, text);
      if (text && (!result.encoded || !a?.family)) {
        const missing = result.missing
          ?.filter((x) => x.trim())
          .slice(0, 12)
          .join(", ");
        $("fontError").textContent =
          "The original font cannot render " +
          (missing ? "these characters: " + missing : "this replacement") +
          ". Load the exact matching full font file to continue.";
        $("fontError").hidden = false;
        return;
      }
      let stretch = selected.stretch || 1;
      if (customFont) {
        const ctx = $("canvas").getContext("2d");
        ctx.font = canvasFont(a, selected.size);
        const w = ctx.measureText(selected.text).width;
        if (w > 0) stretch = selected.w / w;
      }
      c = {
        ...selected,
        page: pageNo,
        text,
        size: selected.size,
        color: a?.color || selected.color,
        bg: selected.bg,
        preserved: true,
        encoded: result.encoded || [""],
        appearance: a || { family: "sans-serif" },
        stretch,
        reverted: false,
      };
    } else {
      const size = Number($("size").value);
      if (!Number.isFinite(size) || size < 4 || size > 150) {
        toast("Choose a font size from 4 to 150.");
        return;
      }
      if (!text.trim()) {
        toast("Enter the text you want to add.");
        return;
      }
      c = {
        ...selected,
        page: pageNo,
        text,
        size,
        font: $("font").value,
        color: $("color").value,
        bg: $("bg").value,
        bold: $("bold").checked,
        reverted: false,
      };
    }
    changes.push(c);
    redoStack = [];
    setMode("edit");
    renderChanges();
    toast("Change applied.");
  };
  $("cancel").onclick = () => setSelection(null);
  $("remove").onclick = () => {
    if (selected) {
      changes.push({ ...selected, page: pageNo, reverted: true });
      redoStack = [];
      setSelection(null);
      renderChanges();
      toast("Change reverted.");
    }
  };
  $("undo").onclick = () => {
    if (changes.length) {
      redoStack.push(changes.pop());
      setSelection(null);
      renderChanges();
      toast("Change undone.");
    }
  };
  $("redo").onclick = () => {
    if (redoStack.length) {
      changes.push(redoStack.pop());
      setSelection(null);
      renderChanges();
      toast("Change restored.");
    }
  };
  function renderSearch() {
    const q = $("search").value.trim().toLowerCase();
    $("results").replaceChildren();
    if (!q) {
      $("matchCount").textContent = "";
      return;
    }
    const found = allItems.filter((i) =>
      (editFor(i)?.reverted ? i.text : (editFor(i)?.text ?? i.text))
        .toLowerCase()
        .includes(q),
    );
    $("matchCount").textContent = found.length + " found";
    for (const i of found) {
      const b = document.createElement("button");
      b.className = "result";
      b.textContent = i.text;
      b.onclick = () => {
        setMode("edit");
        setSelection({ ...i, kind: "replace" });
      };
      $("results").append(b);
    }
  }
  function renderChanges() {
    const list = $("changes");
    list.replaceChildren();
    const active = pdf
      ? Array.from({ length: pdf.numPages }, (_, i) => appliedFor(i + 1)).flat()
      : [];
    $("changeCount").textContent = active.length;
    if (!active.length) {
      const p = document.createElement("p");
      p.textContent = "No changes yet.";
      list.append(p);
    }
    for (const c of active) {
      let b = document.createElement("button");
      b.className = "change-item";
      const small = document.createElement("small");
      small.textContent =
        "Page " + c.page + " · " + (c.kind === "add" ? "Added" : "Replaced");
      b.append(small, document.createTextNode(c.text || "(removed text)"));
      b.onclick = async () => {
        if (pageNo !== c.page) {
          pageNo = c.page;
          await renderPage();
        }
        setMode("edit");
        const it = allItems.find((x) => x.id === c.id);
        setSelection(it ? { ...it, kind: "replace" } : c);
      };
      list.append(b);
    }
    $("fileState").textContent = active.length
      ? "Edited"
      : isSample
        ? "Sample"
        : "Loaded";
    draw();
    renderSearch();
    state();
  }
  async function buildThumbs(seq) {
    const doc = pdf,
      list = $("pageList");
    list.replaceChildren();
    for (let i = 1; i <= doc.numPages; i++) {
      if (seq !== loadSeq || doc !== pdf) return;
      const btn = document.createElement("button");
      btn.className = "thumb-btn";
      btn.dataset.n = i;
      const div = document.createElement("div");
      div.className = "thumb";
      const label = document.createElement("span");
      label.textContent = i;
      btn.append(div, label);
      btn.onclick = () => go(i);
      list.append(btn);
    }
    updateThumbSelection();
    for (let i = 1; i <= doc.numPages; i++) {
      if (seq !== loadSeq || doc !== pdf) return;
      try {
        const page = await doc.getPage(i),
          v = page.getViewport({ scale: 1 }),
          vp = page.getViewport({ scale: 128 / v.width }),
          canvas = document.createElement("canvas");
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        await page.render({
          canvasContext: canvas.getContext("2d"),
          canvas,
          viewport: vp,
        }).promise;
        const el = list.querySelector('[data-n="' + i + '"] .thumb');
        if (el && seq === loadSeq) el.append(canvas);
      } catch {}
    }
  }
  function updateThumbSelection() {
    for (const b of $("pageList").children)
      b.classList.toggle("active", +b.dataset.n === pageNo);
  }
  async function go(n) {
    if (!pdf || n < 1 || n > pdf.numPages || n === pageNo || busy) return;
    pageNo = n;
    try {
      await renderPage();
    } catch (e) {
      toast("Unable to display page.");
      console.error(e);
    }
  }
  $("prev").onclick = () => go(pageNo - 1);
  $("next").onclick = () => go(pageNo + 1);
  $("zoomIn").onclick = () => {
    zoom = Math.min(3, zoom + 0.25);
    draw();
  };
  $("zoomOut").onclick = () => {
    zoom = Math.max(0.5, zoom - 0.25);
    draw();
  };
  $("fit").onclick = () => {
    if (pageSize) {
      zoom = Math.max(
        0.1,
        Math.min(1, ($("stage").clientHeight - 55) / pageSize.h / fitScale),
      );
      draw();
    }
  };
  $("selectMode").onclick = () => setMode("edit");
  $("addMode").onclick = () => setMode("add");
  $("search").oninput = renderSearch;
  $("upload").onclick = () => $("file").click();
  $("file").onchange = async () => {
    const f = $("file").files[0];
    if (f) await readFile(f);
    $("file").value = "";
  };
  async function readFile(file) {
    if (busy) return;
    if (
      !file.name.toLowerCase().endsWith(".pdf") &&
      file.type !== "application/pdf"
    ) {
      toast("Please choose a PDF file.");
      return;
    }
    if (
      changes.length &&
      !confirm("Open another PDF and discard the current unsaved edits?")
    )
      return;
    await openPDF(new Uint8Array(await file.arrayBuffer()), file.name);
  }
  let dragDepth = 0;
  on(root, "dragenter", (e) => {
    if (e.dataTransfer?.types.includes("Files")) {
      e.preventDefault();
      dragDepth++;
      $("dropHint").hidden = false;
    }
  });
  on(root, "dragover", (e) => e.preventDefault());
  on(root, "dragleave", () => {
    if (--dragDepth <= 0) {
      dragDepth = 0;
      $("dropHint").hidden = true;
    }
  });
  on(root, "drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    $("dropHint").hidden = true;
    if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
  });
  on(window, "resize", () => {
    if (pageSize) {
      fitScale = Math.min(
        1,
        Math.max(0.1, ($("stage").clientWidth - 52) / pageSize.w),
      );
      draw();
    }
  });
  $("download").onclick = async () => {
    if (!pdf || busy) return;
    const source = pdf;
    loading(true);
    try {
      let bytes = originalBytes;
      const edited = Array.from({ length: source.numPages }, (_, i) =>
        appliedFor(i + 1),
      );
      if (edited.some((e) => e.length)) {
        const orig = await PDFDocument.load(originalBytes),
          out = await PDFDocument.create();
        for (let i = 0; i < source.numPages; i++) {
          notice("Preparing page " + (i + 1) + " of " + source.numPages + "…");
          if (!edited[i].length) {
            const [page] = await out.copyPages(orig, [i]);
            out.addPage(page);
            continue;
          }
          const page = await source.getPage(i + 1),
            vp = page.getViewport({ scale: 1 }),
            scale = Math.min(3, Math.sqrt(16000000 / (vp.width * vp.height))),
            high = page.getViewport({ scale }),
            c = document.createElement("canvas");
          c.width = Math.ceil(high.width);
          c.height = Math.ceil(high.height);
          const ctx = c.getContext("2d");
          await page.render({
            canvasContext: ctx,
            canvas: c,
            viewport: high,
            background: "#ffffff",
          }).promise;
          paint(ctx, edited[i], scale);
          const img = await out.embedPng(c.toDataURL("image/png"));
          out
            .addPage([vp.width, vp.height])
            .drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
        }
        bytes = await out.save();
      }
      const blob = new Blob([bytes], { type: "application/pdf" }),
        href = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = href;
      a.download = filename.replace(/\.pdf$/i, "") + "-edited.pdf";
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 10000);
      toast("PDF downloaded.");
    } catch (e) {
      console.error(e);
      toast("Export failed: " + e.message);
    } finally {
      loading(false);
      notice("Click any highlighted text area to edit it.");
    }
  };
  async function sample() {
    const d = await PDFDocument.create(),
      p = d.addPage([595, 842]),
      normal = await d.embedFont(StandardFonts.Helvetica),
      bold = await d.embedFont(StandardFonts.HelveticaBold),
      ink = rgb(0.13, 0.18, 0.27),
      muted = rgb(0.36, 0.42, 0.51),
      blue = rgb(0.2, 0.34, 0.75);
    function line(text, x, y, size = 12, font = normal, col = ink) {
      p.drawText(text, { x, y, size, font, color: col });
    }
    p.drawRectangle({ x: 0, y: 810, width: 595, height: 32, color: blue });
    line("SAMPLE DOCUMENT", 54, 770, 10, bold, blue);
    line("Project overview", 54, 719, 31, bold);
    line(
      "A simple example for testing PDF text editing.",
      54,
      685,
      13,
      normal,
      muted,
    );
    p.drawLine({
      start: { x: 54, y: 662 },
      end: { x: 541, y: 662 },
      thickness: 1,
      color: rgb(0.85, 0.88, 0.93),
    });
    line("Project name", 54, 623, 11, bold, muted);
    line("Website redesign", 54, 598, 18, bold);
    line("Prepared for", 54, 551, 11, bold, muted);
    line("Alex Morgan", 54, 526, 16);
    line("Delivery date", 330, 551, 11, bold, muted);
    line("15 January 2027", 330, 526, 16);
    line("Overview", 54, 465, 17, bold);
    line("This document illustrates how to make quick corrections", 54, 435);
    line("without rebuilding an entire PDF. Click a text line to", 54, 415);
    line("change the wording, font size, or text color.", 54, 395);
    line("Next steps", 54, 332, 17, bold);
    line("01   Review the proposed layout", 54, 302);
    line("02   Confirm the final details", 54, 277);
    line("03   Download the updated document", 54, 252);
    p.drawLine({
      start: { x: 54, y: 95 },
      end: { x: 541, y: 95 },
      thickness: 1,
      color: rgb(0.85, 0.88, 0.93),
    });
    line("PDF Studio  /  Example content", 54, 68, 10, normal, muted);
    line("1", 532, 68, 10, normal, muted);
    await openPDF(new Uint8Array(await d.save()), "Sample document.pdf", true);
  }
  (initialFile ? readFile(initialFile) : sample()).catch((err) => {
    if (!listeners.signal.aborted) {
      console.error(err);
      notice("Open a PDF to get started.");
      loading(false);
    }
  });

  on(window, "pdfstudio:import", (event) => {
    if (event.detail instanceof File) readFile(event.detail);
  });

  return () => {
    listeners.abort();
    ++loadSeq;
    ++renderSeq;
    clearTimeout(toastTimer);
    pdf?.destroy();
  };
}

export const toolPages = [
  { mode: "editor", path: "edit-pdf", title: "Edit PDF", description: "Replace text, add text and preserve original appearance.", icon: "T", color: "#6c50d8", tint: "#eee9ff" },
  { mode: "image", path: "image-to-pdf", title: "Image to PDF", description: "Convert your JPG, PNG and WebP images into a PDF.", icon: "▧", color: "#8b42be", tint: "#f5eafb" },
  { mode: "merge", path: "merge-pdf", title: "Merge PDFs", description: "Combine multiple PDF files into a single document.", icon: "▤", color: "#c05a20", tint: "#fff0e5" },
  { mode: "scan", path: "smart-scan", title: "Smart Scan", description: "Capture, auto-crop and enhance document photos.", icon: "▦", color: "#087c76", tint: "#dff6f3" },
  { mode: "word", path: "word-to-pdf", title: "Word to PDF", description: "Convert DOCX documents to PDF.", icon: "W", color: "#255fcb", tint: "#e8f0ff" },
  { mode: "jpg", path: "pdf-to-jpg", title: "PDF to JPG", description: "Export PDF pages as high-quality JPG images.", icon: "▨", color: "#b94a68", tint: "#fce7ed" },
  { mode: "split", path: "split-pdf", title: "Split PDF", description: "Extract selected pages or separate a PDF.", icon: "◫", color: "#6650cf", tint: "#eee9ff" },
  { mode: "rotate", path: "rotate-pdf", title: "Rotate PDF", description: "Turn selected pages without changing their text.", icon: "↻", color: "#087c76", tint: "#dff6f3" },
  { mode: "organize", path: "organize-pdf", title: "Organize Pages", description: "Reorder, keep or remove pages from your PDF.", icon: "▥", color: "#255fcb", tint: "#e8f0ff" },
  { mode: "watermark", path: "watermark-pdf", title: "Watermark PDF", description: "Add a custom text watermark to selected pages.", icon: "Aa", color: "#b94a68", tint: "#fce7ed" },
  { mode: "compress", path: "compress-pdf", title: "Compress PDF", description: "Reduce image-based PDF size with adjustable quality.", icon: "⇥", color: "#c05a20", tint: "#fff0e5" },
  { mode: "extract", path: "extract-text", title: "Extract Text", description: "Export selectable PDF text into a TXT file.", icon: "≡", color: "#6650cf", tint: "#eee9ff" },
];

// Accept both clean URLs and older hash links.
export function readRoute(location) {
  const hashPath = (location.hash || "").replace(/^#\/?/, "").replace(/\/$/, "");
  const normalPath = (location.pathname || "/").replace(/^\/+|\/+$/g, "");
  const path = location.hash?.startsWith("#/") ? hashPath : normalPath;
  return toolPages.find(tool => tool.path === path)?.mode || "home";
}

export function pathFor(mode) {
  const tool = toolPages.find(item => item.mode === mode);
  return tool ? "/" + tool.path : "/";
}

// Preserve normal browser behavior for Ctrl/Cmd-click, middle-click, etc.
export function openLink(event, mode, navigate) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey ||
      event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(mode);
}

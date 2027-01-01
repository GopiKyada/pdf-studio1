import { memo, useCallback, useEffect, useRef, useState } from "react";
import Header from "./components/Header.jsx";
import EditorToolbar from "./components/EditorToolbar.jsx";
import EditorWorkspace from "./components/EditorWorkspace.jsx";
import UtilityToolbar from "./components/UtilityToolbar.jsx";
import ToolsDialog from "./components/ToolsDialog.jsx";
import Dashboard from "./components/Dashboard.jsx";
import { toolPages, readRoute, pathFor, openLink } from "./lib/routes.mjs";
import { mountEditor } from "./lib/editor-engine.mjs";

// Keep the editor mounted once visited so switching tools does not lose its
// document or changes. Recalculate the canvas size when it becomes visible.
const Editor = memo(function Editor({ active, onOpen, importFile }) {
  const root = useRef(null);
  const lastImport = useRef(importFile);
  useEffect(() => mountEditor(root.current, lastImport.current), []);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    return () => cancelAnimationFrame(frame);
  }, [active]);
  useEffect(() => {
    if (active && importFile && importFile !== lastImport.current) {
      lastImport.current = importFile;
      window.dispatchEvent(new CustomEvent("pdfstudio:import", { detail: importFile }));
    }
  }, [active, importFile]);

  return (
    <div className="editor-route" hidden={!active}>
      <div className="app-shell" ref={root}>
        <nav className="editor-dashboard-nav">
          <a href="/" onClick={e => openLink(e, "home", onOpen)}>← All tools</a>
        </nav>
        <Header />
        <EditorToolbar />
        <UtilityToolbar onOpen={onOpen} />
        <EditorWorkspace />
        <div id="dropHint" hidden>Drop your PDF here</div>
        <div id="toast" role="status" hidden />
      </div>
    </div>
  );
});

export default function App() {
  const [route, setRoute] = useState(() => readRoute(window.location));
  const [editorVisited, setEditorVisited] = useState(route === "editor");
  const [importFile, setImportFile] = useState(null);

  useEffect(() => {
    const changeRoute = () => {
      const next = readRoute(window.location);
      if (next === "editor") setEditorVisited(true);
      setRoute(next);
      window.scrollTo(0, 0);
    };
    // Upgrade old bookmarks without a page reload. Back/Forward remain native.
    if (window.location.hash.startsWith("#/")) {
      window.history.replaceState(null, "", pathFor(readRoute(window.location)));
    }
    window.addEventListener("popstate", changeRoute);
    window.addEventListener("hashchange", changeRoute);
    return () => {
      window.removeEventListener("popstate", changeRoute);
      window.removeEventListener("hashchange", changeRoute);
    };
  }, []);

  const openTool = useCallback(mode => {
    const nextPath = pathFor(mode);
    if (window.location.pathname !== nextPath || window.location.hash) {
      window.history.pushState(null, "", nextPath);
    }
    if (mode === "editor") setEditorVisited(true);
    setRoute(mode);
    window.scrollTo(0, 0);
  }, []);
  const importResult = useCallback(file => {
    setImportFile(file);
    setEditorVisited(true);
    openTool("editor");
  }, [openTool]);
  const selectedTool = toolPages.find(tool => tool.mode === route);

  useEffect(() => {
    document.title = route === "home" ? "PDF Studio — All tools" : selectedTool.title + " | PDF Studio";
  }, [route, selectedTool]);

  return (
    <>
      {(editorVisited || route === "editor") && (
        <Editor active={route === "editor"} onOpen={openTool} importFile={importFile} />
      )}
      {route !== "editor" && (
        <div className="dashboard-shell">
          <header className="dashboard-header">
            <a href="/" onClick={e => openLink(e, "home", openTool)} className="dashboard-brand">PDF Studio</a>
            {route !== "home" && <a href="/" onClick={e => openLink(e, "home", openTool)} className="dashboard-back">← All tools</a>}
          </header>
          {route === "home" ? <Dashboard onOpen={openTool} /> : (
            <main className={"studio-tool-page"+(route==="scan"?" studio-scan-page":"")}>
              <ToolsDialog key={route} mode={route} onClose={() => openTool("home")} onImport={importResult} />
            </main>
          )}
        </div>
      )}
    </>
  );
}

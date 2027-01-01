import { toolPages, pathFor, openLink } from "../lib/routes.mjs";

export default function Dashboard({ onOpen }) {
  return (
    <main className="studio-dashboard">
      <div className="dash-heading">
        <h1>PDF Studio</h1>
        <p>Choose a tool to edit, convert or organize your documents.</p>
      </div>
      <section className="dashboard-grid" aria-label="Document tools">
        {toolPages.map(tool => (
          <a key={tool.mode} href={pathFor(tool.mode)} onClick={e => openLink(e, tool.mode, onOpen)} className="dashboard-card" data-mode={tool.mode}>
            <span className="dashboard-icon" style={{ color: tool.color, background: tool.tint }} aria-hidden="true">{tool.icon}</span>
            <h2>{tool.title}</h2>
            <p>{tool.description}</p>
            <span className="dashboard-open">Open tool <span aria-hidden="true">→</span></span>
          </a>
        ))}
      </section>
      <p className="dashboard-privacy">Your documents stay on your device.</p>
    </main>
  );
}

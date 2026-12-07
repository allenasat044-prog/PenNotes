import type { PluginHost } from "../plugins/host";
import { PERMISSIONS, type PluginInfo } from "../plugins/types";

const STATUS: Record<PluginInfo["status"], string> = { disabled: "Off", starting: "Starting…", running: "On", error: "Problem", "needs-approval": "Needs your approval" };

export default function PluginsView({ host, confirm, onError, onNotice }: {
  host: PluginHost; confirm: (title: string, body: string, ok?: string) => Promise<boolean>; onError: (m: string) => void; onNotice: (m: string) => void;
}) {
  const list = host.list();
  const approve = async (p: PluginInfo) => {
    const m = p.manifest;
    const lines = m.permissions.length ? m.permissions.map((k) => `•  ${PERMISSIONS[k]}`).join("\n") : "•  Nothing: it only runs by itself inside its sandbox.";
    const ok = await confirm(`${p.status === "needs-approval" ? "Review" : "Turn on"} “${m.name}”?`, `${p.status === "needs-approval" ? "This plugin was updated and now asks for:" : "This plugin will be able to:"}\n${lines}\n\nPlugins run in a locked sandbox: they cannot read your files, use the network, or touch anything outside the list above.`, "Turn on");
    if (ok) await host.enable(m.id);
  };
  return (
    <section className="plugins">
      <h2>Plugins</h2>
      <p className="lead">Plugins add pen tools, toolbar buttons, commands and export formats. Each one lives in a folder inside your vault (<code>.pennotes/plugins/</code>) with a <code>manifest.json</code> and a <code>main.js</code>. Nothing runs until you turn it on, and a plugin only gets the permissions you see here.</p>
      <div className="row">
        <button className="primary" onClick={async () => { try { const n = await host.installSamples(); onNotice(n ? `Installed ${n} example plugin${n > 1 ? "s" : ""}. Turn them on below.` : "The example plugins are already installed."); } catch (e) { onError(String(e)); } }}>Install the example plugins</button>
        <button onClick={() => host.reload().catch((e) => onError(String(e)))}>Reload plugins</button>
        {window.pen && <button onClick={() => window.pen!.vault.reveal(".pennotes/plugins")}>Open plugins folder</button>}
      </div>
      {list.length === 0 && <p className="empty">No plugins installed yet. Install the examples to try them, or drop a plugin folder into the plugins folder and press “Reload plugins”.</p>}
      <div style={{ marginTop: 16 }}>
        {list.map((p) => (
          <article className="plugin" key={p.manifest.id} data-plugin={p.manifest.id}>
            <header><h3>{p.manifest.name}</h3><span className="ver">v{p.manifest.version}</span><span className={`badge ${p.status}`}>{STATUS[p.status]}</span></header>
            {p.manifest.description && <p>{p.manifest.description}</p>}
            <div className="perms">{p.manifest.permissions.length ? p.manifest.permissions.map((k) => <span key={k}><code>{k}</code> {PERMISSIONS[k]}</span>) : <span>No special permissions.</span>}</div>
            {p.error && <p className="error">{p.error}</p>}
            <div className="row">
              {p.status === "running" || p.status === "starting" ? <button onClick={() => host.disable(p.manifest.id)}>Turn off</button>
                : p.status === "error" ? null : <button className="primary" onClick={() => approve(p)}>{p.status === "needs-approval" ? "Review and approve" : "Turn on"}</button>}
            </div>
            {p.log.length > 0 && <div className="logs" aria-label="Plugin log">{p.log.join("\n")}</div>}
          </article>
        ))}
      </div>
    </section>
  );
}

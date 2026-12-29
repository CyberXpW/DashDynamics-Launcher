import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Link2,
  LogOut,
  Package,
  Play,
  RefreshCw,
  Server,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import {
  cancelDownload,
  getLauncherState,
  installTool,
  launchTool,
  linkExistingTool,
  logout,
  openFolder,
  saveLauncherConfig,
  testEndpoint,
  uninstallTool,
} from "../api";
import type {
  DownloadProgressEvent,
  EndpointTestResult,
  LauncherState,
  ToolView,
} from "../types";

interface Props {
  state: LauncherState;
  onStateChange: (next: LauncherState) => void;
  onSignedOut: () => void;
}

function fmtBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function pickDirectory(title: string, defaultPath?: string): Promise<string | null> {
  const picked = await openDialog({
    directory: true,
    multiple: false,
    title,
    defaultPath: defaultPath || undefined,
  });
  return typeof picked === "string" ? picked : null;
}

export function LauncherHome({ state, onStateChange, onSignedOut }: Props) {
  const [tab, setTab] = useState<"apps" | "settings">("apps");
  const [selectedId, setSelectedId] = useState<string>(state.tools[0]?.id ?? "dash-clipper");
  const [downloads, setDownloads] = useState<Record<string, DownloadProgressEvent>>({});
  const [installModalTool, setInstallModalTool] = useState<ToolView | null>(null);
  const [customDownloadUrl, setCustomDownloadUrl] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Settings form state
  const [authEp, setAuthEp] = useState(state.config.authEndpoint);
  const [catalogUrl, setCatalogUrl] = useState(state.config.catalogUrl);
  const [installRoot, setInstallRoot] = useState(state.config.defaultInstallRoot);
  const [epResult, setEpResult] = useState<EndpointTestResult | null>(null);
  const [savingCfg, setSavingCfg] = useState(false);

  useEffect(() => {
    setAuthEp(state.config.authEndpoint);
    setCatalogUrl(state.config.catalogUrl);
    setInstallRoot(state.config.defaultInstallRoot);
  }, [state.config]);

  useEffect(() => {
    let alive = true;
    const unlistenP = listen<DownloadProgressEvent>("launcher://download", (ev) => {
      if (!alive || !ev.payload) return;
      const d = ev.payload;
      setDownloads((prev) => {
        if (d.stage === "done" || d.stage === "cancelled") {
          const next = { ...prev };
          delete next[d.toolId];
          return next;
        }
        return { ...prev, [d.toolId]: d };
      });
    });
    return () => {
      alive = false;
      void unlistenP.then((u) => u());
    };
  }, []);

  const refresh = async () => {
    try {
      const next = await getLauncherState();
      onStateChange(next);
    } catch (e) {
      setNotice({ kind: "err", text: String(e) });
    }
  };

  const selectedTool = state.tools.find((t) => t.id === selectedId) ?? state.tools[0] ?? null;

  const handleLaunch = async (tool: ToolView) => {
    setNotice(null);
    setBusyId(tool.id);
    try {
      await launchTool(tool.id);
      setNotice({ kind: "ok", text: `${tool.name} iniciado com sessão autenticada.` });
      await refresh();
    } catch (e) {
      setNotice({ kind: "err", text: String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const handleLinkLocal = async (tool: ToolView) => {
    setNotice(null);
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: `Selecionar pasta instalada de ${tool.name}`,
        defaultPath: state.config.defaultInstallRoot,
      });
      if (!picked || typeof picked !== "string") return;
      const next = await linkExistingTool(tool.id, picked);
      onStateChange(next);
      setNotice({ kind: "ok", text: `${tool.name} vinculado a ${picked}.` });
    } catch (e) {
      setNotice({ kind: "err", text: String(e) });
    }
  };

  const handleInstall = async (tool: ToolView, urlOverride?: string) => {
    if (!tool.downloadUrl && !urlOverride?.trim()) {
      setCustomDownloadUrl("");
      setInstallModalTool(tool);
      return;
    }
    setNotice(null);
    setBusyId(tool.id);
    setInstallModalTool(null);
    try {
      const installDir = await pickDirectory(
        `Pasta de instalação de ${tool.name}`,
        state.config.defaultInstallRoot,
      );
      if (!installDir) return;
      const defaultCache = state.sharedDataDir || state.config.defaultInstallRoot;
      const cacheDir = await pickDirectory(`Pasta de cache de ${tool.name}`, defaultCache);
      if (!cacheDir) return;
      await installTool({
        toolId: tool.id,
        downloadUrlOverride: urlOverride?.trim() || undefined,
        installDir,
        cacheDir,
      });
      await refresh();
      setNotice({ kind: "ok", text: `${tool.name} instalado com sucesso!` });
      // após a instalação, muda para o botão Abrir e inicia o app
      await handleLaunch(tool);
    } catch (e) {
      setNotice({ kind: "err", text: String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (tool: ToolView) => {
    setNotice(null);
    setBusyId(tool.id);
    try {
      const next = await uninstallTool(tool.id, false);
      onStateChange(next);
      setNotice({ kind: "ok", text: `${tool.name} desvinculado do Launcher (arquivos mantidos no disco).` });
    } catch (e) {
      setNotice({ kind: "err", text: String(e) });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async () => {
    setNotice(null);
    setSavingCfg(true);
    try {
      await saveLauncherConfig({
        authEndpoint: authEp,
        catalogUrl,
        defaultInstallRoot: installRoot,
      });
      const res = await testEndpoint(authEp);
      setEpResult(res);
      await refresh();
      setNotice({ kind: "ok", text: "Configurações do Launcher salvas." });
    } catch (e) {
      setNotice({ kind: "err", text: String(e) });
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSignOut = async () => {
    await logout().catch(() => {});
    onSignedOut();
  };

  const user = state.session?.user;
  const initials = (user?.name || "DD").slice(0, 2).toUpperCase();

  return (
    <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
      {/* Sidebar enxuta */}
      <aside
        style={{
          width: 236,
          borderRight: "1px solid var(--border)",
          background: "rgba(15, 19, 28, 0.72)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 14,
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <button
            type="button"
            className={`dd-btn ${tab === "apps" ? "primary" : "ghost"}`}
            style={{ justifyContent: "flex-start" }}
            onClick={() => setTab("apps")}
          >
            <Package size={15} /> Ferramentas Dash
          </button>
          <button
            type="button"
            className={`dd-btn ${tab === "settings" ? "primary" : "ghost"}`}
            style={{ justifyContent: "flex-start" }}
            onClick={() => setTab("settings")}
          >
            <Settings size={15} /> Endpoint & Pastas
          </button>

          <div style={{ marginTop: 14, fontSize: 11, fontWeight: 600, color: "var(--text-faint)", padding: "0 8px" }}>
            SUÍTE DASH
          </div>
          {state.tools.map((t) => (
            <button
              key={t.id}
              type="button"
              className="dd-btn ghost sm"
              style={{
                justifyContent: "space-between",
                background: tab === "apps" && selectedTool?.id === t.id ? "rgba(255,255,255,0.06)" : undefined,
                color: tab === "apps" && selectedTool?.id === t.id ? "var(--text)" : "var(--text-muted)",
              }}
              onClick={() => {
                setTab("apps");
                setSelectedId(t.id);
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: t.accent, flexShrink: 0 }} />
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.name}</span>
              </span>
              {t.installed && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--ok)" }} />}
            </button>
          ))}
        </div>

        {/* Cartão de usuário */}
        <div
          className="dd-card"
          style={{
            padding: 10,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            background: "var(--surface-2)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                background: "rgba(99, 102, 241, 0.25)",
                border: "1px solid rgba(99, 102, 241, 0.45)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 700,
                fontSize: 12,
                color: "#c7d2fe",
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {user?.name || "Usuário Dash"}
              </div>
              <div style={{ fontSize: 10, color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {user?.email}
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <span className={`dd-badge ${state.session?.mode === "remote" ? "ok" : "accent"}`} style={{ fontSize: 10 }}>
              {state.session?.mode === "remote" ? "Conta Online" : "Sessão Local"}
            </span>
            <button type="button" className="dd-btn ghost sm" onClick={() => void handleSignOut()} title="Sair da conta">
              <LogOut size={12} /> Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Conteúdo principal */}
      <main style={{ flex: 1, overflowY: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 18 }}>
        {notice && (
          <div className={notice.kind === "ok" ? "dd-ok" : "dd-err"} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>{notice.text}</span>
            <button type="button" className="dd-win-btn" onClick={() => setNotice(null)}>
              <X size={13} />
            </button>
          </div>
        )}

        {tab === "apps" ? (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Suas Ferramentas</h1>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
                  Instale, atualize e abra aplicativos Dash em pastas separadas usando a mesma sessão autenticada.
                </p>
              </div>
              <button type="button" className="dd-btn sm" onClick={() => void refresh()}>
                <RefreshCw size={13} /> Atualizar status
              </button>
            </div>

            {selectedTool && (() => {
              const dl = downloads[selectedTool.id];
              const isBusy = busyId === selectedTool.id;
              return (
                <section
                  className="dd-card"
                  style={{
                    padding: 22,
                    display: "flex",
                    flexDirection: "column",
                    gap: 16,
                    background: `linear-gradient(145deg, rgba(22, 27, 40, 0.96), rgba(15, 19, 28, 0.98))`,
                    borderColor: "rgba(99, 102, 241, 0.28)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
                    <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                      <div
                        style={{
                          width: 52,
                          height: 52,
                          borderRadius: 13,
                          background: `linear-gradient(135deg, ${selectedTool.accent}, #0f172a)`,
                          border: "1px solid rgba(255,255,255,0.16)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontWeight: 800,
                          fontSize: 18,
                          color: "#fff",
                        }}
                      >
                        {selectedTool.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                      </div>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>{selectedTool.name}</h2>
                          <span className="dd-badge">{selectedTool.category}</span>
                          <span className="dd-badge">v{selectedTool.installedVersion || selectedTool.version}</span>
                          {selectedTool.running ? (
                            <span className="dd-badge ok">Em execução</span>
                          ) : selectedTool.installed ? (
                            <span className="dd-badge ok">Instalado</span>
                          ) : selectedTool.status === "coming_soon" ? (
                            <span className="dd-badge warn">Em breve</span>
                          ) : (
                            <span className="dd-badge">Não instalado</span>
                          )}
                        </div>
                        <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
                          {selectedTool.tagline}
                        </div>
                      </div>
                    </div>

                    {/* Ações principais */}
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      {selectedTool.status === "coming_soon" ? (
                        <button type="button" className="dd-btn" disabled>
                          Em desenvolvimento
                        </button>
                      ) : dl ? (
                        <button type="button" className="dd-btn danger" onClick={() => void cancelDownload(selectedTool.id)}>
                          <X size={14} /> Cancelar ({dl.pct}%)
                        </button>
                      ) : selectedTool.installed ? (
                        <>
                          <button
                            type="button"
                            className="dd-btn primary"
                            disabled={isBusy}
                            onClick={() => void handleLaunch(selectedTool)}
                          >
                            <Play size={14} /> {selectedTool.running ? "Abrir outra janela" : `Abrir ${selectedTool.name}`}
                          </button>
                          {selectedTool.updateAvailable && (
                            <button
                              type="button"
                              className="dd-btn"
                              disabled={isBusy}
                              onClick={() => void handleInstall(selectedTool)}
                            >
                              <Download size={14} /> Atualizar para v{selectedTool.version}
                            </button>
                          )}
                          {selectedTool.installDir && (
                            <button
                              type="button"
                              className="dd-btn"
                              title="Abrir pasta de instalação"
                              onClick={() => void openFolder(selectedTool.installDir!)}
                            >
                              <FolderOpen size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="dd-btn ghost"
                            title="Desvincular do Launcher"
                            onClick={() => void handleUninstall(selectedTool)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="dd-btn primary"
                            disabled={isBusy}
                            onClick={() => void handleInstall(selectedTool)}
                          >
                            <Download size={14} /> {isBusy ? "Instalando..." : "Baixar e Instalar"}
                          </button>
                          <button
                            type="button"
                            className="dd-btn"
                            disabled={isBusy}
                            onClick={() => void handleLinkLocal(selectedTool)}
                            title="Vincular pasta ou .exe já existente neste PC"
                          >
                            <Link2 size={14} /> Vincular pasta local
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {dl && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-muted)" }}>
                        <span>{dl.note || "Baixando..."}</span>
                        <span>
                          {dl.pct}% {dl.totalBytes ? `· ${fmtBytes(dl.downloadedBytes)} / ${fmtBytes(dl.totalBytes)}` : ""}
                        </span>
                      </div>
                      <div style={{ height: 6, borderRadius: 999, background: "#0b0e16", overflow: "hidden", border: "1px solid var(--border)" }}>
                        <div style={{ width: `${Math.max(4, dl.pct)}%`, height: "100%", background: "var(--accent)", transition: "width 120ms linear" }} />
                      </div>
                    </div>
                  )}

                  <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55 }}>
                    {selectedTool.description}
                  </p>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                    <div style={{ padding: 12, borderRadius: 10, background: "#0b0e16", border: "1px solid var(--border)" }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-faint)", marginBottom: 6 }}>
                        DESTAQUES DA VERSÃO
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
                        {selectedTool.releaseNotes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    </div>

                    <div style={{ padding: 12, borderRadius: 10, background: "#0b0e16", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-faint)" }}>
                        ISOLAMENTO & INSTALAÇÃO
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)", wordBreak: "break-all" }}>
                        <strong>Pasta esperada:</strong>{" "}
                        {selectedTool.installDir || `${state.config.defaultInstallRoot}\\${selectedTool.name}`}
                      </div>
                      {selectedTool.exePath && (
                        <div style={{ fontSize: 11, color: "var(--text-faint)", wordBreak: "break-all" }}>
                          <strong>Executável:</strong> {selectedTool.exePath}
                        </div>
                      )}
                      {selectedTool.sizeLabel && !selectedTool.installed && (
                        <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
                          <strong>Tamanho estimado:</strong> {selectedTool.sizeLabel}
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              );
            })()}

            {/* Lista de todas as ferramentas */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
              {state.tools.map((t) => (
                <div
                  key={t.id}
                  onClick={() => setSelectedId(t.id)}
                  className="dd-card"
                  style={{
                    padding: 14,
                    cursor: "pointer",
                    borderColor: selectedTool?.id === t.id ? "rgba(99, 102, 241, 0.55)" : "var(--border)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 14 }}>{t.name}</strong>
                    {t.installed ? (
                      <span className="dd-badge ok">Pronto</span>
                    ) : t.status === "coming_soon" ? (
                      <span className="dd-badge warn">Em breve</span>
                    ) : (
                      <span className="dd-badge">Disponível</span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.4 }}>
                    {t.tagline}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <section className="dd-card" style={{ padding: 20, maxWidth: 680, display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Endpoint de Login, Catálogo e Pastas</h2>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
                Deixe o Auth Endpoint vazio para usar o modo local enquanto não publica seu servidor ou Firebase.
              </p>
            </div>

            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Auth Endpoint (Login / Cadastro)</span>
              <input
                className="dd-input"
                value={authEp}
                onChange={(e) => { setAuthEp(e.target.value); setEpResult(null); }}
                placeholder="https://api.seudominio.com"
              />
              <span style={{ fontSize: 11, color: "var(--text-faint)" }}>
                Rotas usadas pelo Launcher: <code>POST /auth/login</code>, <code>POST /auth/register</code> e <code>GET /health</code>.
              </span>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>URL do Catálogo Remoto (manifesto JSON de apps)</span>
              <input
                className="dd-input"
                value={catalogUrl}
                onChange={(e) => setCatalogUrl(e.target.value)}
                placeholder="https://cdn.seudominio.com/dash-catalog.json (vazio = catálogo interno)"
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Pasta raiz padrão das ferramentas</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="dd-input"
                  value={installRoot}
                  onChange={(e) => setInstallRoot(e.target.value)}
                />
                <button
                  type="button"
                  className="dd-btn"
                  onClick={async () => {
                    const picked = await openDialog({ directory: true, multiple: false, defaultPath: installRoot });
                    if (typeof picked === "string") setInstallRoot(picked);
                  }}
                >
                  <FolderOpen size={14} /> Escolher
                </button>
              </div>
              <span style={{ fontSize: 11, color: "var(--text-faint)" }}>
                Cada ferramenta fica isolada em uma subpasta (ex.: <code>{installRoot}\Dash Clipper</code>).
              </span>
            </label>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, paddingTop: 6, borderTop: "1px solid var(--border)" }}>
              <button
                type="button"
                className="dd-btn sm ghost"
                onClick={() => void openFolder(state.sharedDataDir)}
              >
                <ExternalLink size={13} /> Pasta de sessão compartilhada
              </button>
              <button type="button" className="dd-btn primary" disabled={savingCfg} onClick={() => void handleSaveSettings()}>
                <Server size={14} /> {savingCfg ? "Salvando..." : "Salvar e Testar Endpoint"}
              </button>
            </div>

            {epResult && (
              <div className={epResult.ok ? "dd-ok" : "dd-err"} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <CheckCircle2 size={14} />
                <span>{epResult.message}</span>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal simples para informar URL manual do pacote caso catálogo remoto ainda não esteja publicado */}
      {installModalTool && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 50,
            padding: 20,
          }}
          onClick={() => setInstallModalTool(null)}
        >
          <div
            className="dd-card"
            style={{ width: "100%", maxWidth: 440, padding: 20, display: "flex", flexDirection: "column", gap: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 15 }}>Baixar {installModalTool.name}</strong>
              <button type="button" className="dd-win-btn" onClick={() => setInstallModalTool(null)}>
                <X size={14} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
              Nenhuma URL remota foi configurada no catálogo ainda. Cole a URL de download do pacote (<code>.zip</code> ou <code>.exe</code>) ou vincule a pasta local já existente.
            </p>
            <input
              className="dd-input"
              value={customDownloadUrl}
              onChange={(e) => setCustomDownloadUrl(e.target.value)}
              placeholder="https://.../DashClipper-win-x64.zip"
              autoFocus
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="dd-btn"
                onClick={() => {
                  const t = installModalTool;
                  setInstallModalTool(null);
                  void handleLinkLocal(t);
                }}
              >
                <Link2 size={13} /> Vincular pasta local
              </button>
              <button
                type="button"
                className="dd-btn primary"
                disabled={!customDownloadUrl.trim()}
                onClick={() => void handleInstall(installModalTool, customDownloadUrl)}
              >
                <Download size={13} /> Baixar agora
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

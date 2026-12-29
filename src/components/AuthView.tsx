import { useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, Link2, LogIn, Server, UserPlus } from "lucide-react";
import { login, register, saveLauncherConfig, testEndpoint } from "../api";
import type { EndpointTestResult, LauncherConfig, LauncherSession } from "../types";

interface Props {
  config: LauncherConfig;
  onAuthenticated: (session: LauncherSession, nextCfg?: LauncherConfig) => void;
}

export function AuthView({ config, onAuthenticated }: Props) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [endpointOpen, setEndpointOpen] = useState(false);
  const [endpointInput, setEndpointInput] = useState(config.authEndpoint);
  const [endpointTest, setEndpointTest] = useState<EndpointTestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const activeEndpoint = endpointInput.trim();

  const handleSaveEndpoint = async () => {
    setErr(null);
    setTesting(true);
    try {
      const saved = await saveLauncherConfig({ authEndpoint: endpointInput });
      const res = await testEndpoint(saved.authEndpoint);
      setEndpointTest(res);
    } catch (e) {
      setErr(String(e));
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      let nextCfg: LauncherConfig | undefined;
      if (endpointInput.trim() !== config.authEndpoint.trim()) {
        nextCfg = await saveLauncherConfig({ authEndpoint: endpointInput });
      }
      const session =
        mode === "login"
          ? await login({ email, password, endpointOverride: endpointInput })
          : await register({ name, email, password, endpointOverride: endpointInput });
      onAuthenticated(session, nextCfg);
    } catch (e2) {
      setErr(String(e2));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        overflowY: "auto",
      }}
    >
      <div
        className="dd-card"
        style={{
          width: "100%",
          maxWidth: 420,
          padding: 24,
          display: "flex",
          flexDirection: "column",
          gap: 16,
          animation: "ddFadeIn 240ms ease",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "linear-gradient(135deg, #6366f1, #22d3ee)",
                color: "#080a0f",
                fontWeight: 800,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 14,
              }}
            >
              DD
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>Acessar Dash Dynamics</div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                Conta única para baixar e abrir ferramentas Dash
              </div>
            </div>
          </div>
          <span className={`dd-badge ${activeEndpoint ? "ok" : "warn"}`}>
            <Server size={11} />
            {activeEndpoint ? "API Conectada" : "Modo Local"}
          </span>
        </div>

        <div style={{ display: "flex", gap: 6, background: "#0b0e16", padding: 4, borderRadius: 10, border: "1px solid var(--border)" }}>
          <button
            type="button"
            className={`dd-btn sm ${mode === "login" ? "primary" : "ghost"}`}
            style={{ flex: 1 }}
            onClick={() => { setMode("login"); setErr(null); }}
          >
            <LogIn size={13} /> Entrar
          </button>
          <button
            type="button"
            className={`dd-btn sm ${mode === "register" ? "primary" : "ghost"}`}
            style={{ flex: 1 }}
            onClick={() => { setMode("register"); setErr(null); }}
          >
            <UserPlus size={13} /> Criar conta
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {mode === "register" && (
            <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Nome</span>
              <input
                className="dd-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Seu nome ou estúdio"
                required
              />
            </label>
          )}
          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>E-mail</span>
            <input
              type="email"
              className="dd-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@exemplo.com"
              required
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Senha</span>
            <input
              type="password"
              className="dd-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              required
            />
          </label>

          {err && <div className="dd-err">{err}</div>}

          <button type="submit" className="dd-btn primary" disabled={busy} style={{ marginTop: 2 }}>
            <KeyRound size={14} />
            {busy ? "Autenticando..." : mode === "login" ? "Entrar no Launcher" : "Criar conta e entrar"}
          </button>
        </form>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <button
            type="button"
            className="dd-btn ghost sm"
            style={{ width: "100%", justifyContent: "space-between" }}
            onClick={() => setEndpointOpen((o) => !o)}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Link2 size={13} /> Configurar Endpoint de API (opcional)
            </span>
            <span style={{ fontSize: 11 }}>{endpointOpen ? "Ocultar" : "Abrir"}</span>
          </button>

          {endpointOpen && (
            <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
              <input
                className="dd-input"
                value={endpointInput}
                onChange={(e) => { setEndpointInput(e.target.value); setEndpointTest(null); }}
                placeholder="https://api.seudominio.com (vazio = modo local)"
              />
              <div style={{ fontSize: 11, color: "var(--text-faint)", lineHeight: 1.4 }}>
                Espera rotas <code>POST /auth/login</code>, <code>POST /auth/register</code> e <code>GET /health</code> retornando <code>{`{ token, user }`}</code>.
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="dd-btn sm" disabled={testing} onClick={() => void handleSaveEndpoint()}>
                  {testing ? "Testando..." : "Salvar e Testar"}
                </button>
              </div>
              {endpointTest && (
                <div className={endpointTest.ok ? "dd-ok" : "dd-err"} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <CheckCircle2 size={13} />
                  <span>{endpointTest.message}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

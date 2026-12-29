import { useEffect, useState } from "react";
import { getLauncherState } from "./api";
import { AuthView } from "./components/AuthView";
import { LauncherHome } from "./components/LauncherHome";
import { SplashScreen } from "./components/SplashScreen";
import { TitleBar } from "./components/TitleBar";
import type { LauncherState } from "./types";

export default function App() {
  const [state, setState] = useState<LauncherState | null>(null);
  const [splashDone, setSplashDone] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const minSplash = new Promise((r) => window.setTimeout(r, 700));
    Promise.all([getLauncherState(), minSplash])
      .then(([st]) => {
        if (!alive) return;
        setState(st);
        setSplashDone(true);
      })
      .catch((e) => {
        if (!alive) return;
        setInitError(String(e));
        setSplashDone(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="dd-shell">
      <TitleBar />
      {!splashDone || !state ? (
        initError ? (
          <div style={{ padding: 24 }}>
            <div className="dd-err">Falha ao inicializar Launcher: {initError}</div>
          </div>
        ) : (
          <SplashScreen />
        )
      ) : !state.session ? (
        <AuthView
          config={state.config}
          onAuthenticated={(session, nextCfg) => {
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    session,
                    config: nextCfg ?? prev.config,
                  }
                : prev,
            );
          }}
        />
      ) : (
        <LauncherHome
          state={state}
          onStateChange={setState}
          onSignedOut={() => {
            setState((prev) => (prev ? { ...prev, session: null } : prev));
          }}
        />
      )}
    </div>
  );
}

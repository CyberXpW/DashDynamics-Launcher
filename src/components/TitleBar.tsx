import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, Copy, X } from "lucide-react";

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => {});
    const unlistenPromise = win.onResized(() => {
      void win.isMaximized().then(setMaximized).catch(() => {});
    });
    return () => {
      void unlistenPromise.then((u) => u());
    };
  }, []);

  return (
    <header className="dd-titlebar" data-tauri-drag-region>
      <div className="dd-title-brand" data-tauri-drag-region>
        <span className="dd-dot" />
        <span>DASH DYNAMICS</span>
        <span style={{ color: "var(--text-faint)", fontWeight: 500 }}>· Launcher</span>
      </div>
      <div className="dd-win-btns">
        <button
          type="button"
          className="dd-win-btn"
          title="Minimizar"
          onClick={() => void getCurrentWindow().minimize()}
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          className="dd-win-btn"
          title={maximized ? "Restaurar" : "Maximizar"}
          onClick={() => void getCurrentWindow().toggleMaximize()}
        >
          {maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button
          type="button"
          className="dd-win-btn close"
          title="Fechar"
          onClick={() => void getCurrentWindow().close()}
        >
          <X size={14} />
        </button>
      </div>
    </header>
  );
}

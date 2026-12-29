export function SplashScreen({ status = "Carregando suíte Dash Dynamics..." }: { status?: string }) {
  return (
    <div className="dd-splash">
      <div className="dd-splash-logo">DD</div>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "0.02em" }}>
          Dash Dynamics
        </div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
          {status}
        </div>
      </div>
    </div>
  );
}

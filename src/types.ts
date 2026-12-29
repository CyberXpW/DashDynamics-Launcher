export interface UserProfile {
  id: string;
  name: string;
  email: string;
  plan: string;
  avatarUrl?: string | null;
}

export interface LauncherSession {
  token: string;
  user: UserProfile;
  endpoint: string;
  mode: "remote" | "local";
  signedInAt: string;
  expiresAt?: string | null;
}

export interface InstalledToolRecord {
  installDir: string;
  exePath: string;
  installedVersion: string;
  installedAt: string;
  cacheDir?: string;
}

export interface LauncherConfig {
  authEndpoint: string;
  catalogUrl: string;
  defaultInstallRoot: string;
  tools: Record<string, InstalledToolRecord>;
}

export interface ToolView {
  id: string;
  name: string;
  tagline: string;
  description: string;
  version: string;
  status: "available" | "coming_soon";
  category: string;
  accent: string;
  exeNames: string[];
  downloadUrl?: string | null;
  sha256?: string | null;
  sizeLabel?: string | null;
  releaseNotes: string[];
  installed: boolean;
  updateAvailable: boolean;
  running: boolean;
  installDir?: string | null;
  exePath?: string | null;
  installedVersion?: string | null;
}

export interface LauncherState {
  config: LauncherConfig;
  session: LauncherSession | null;
  tools: ToolView[];
  sharedDataDir: string;
}

export interface EndpointTestResult {
  ok: boolean;
  status?: number | null;
  latencyMs: number;
  message: string;
}

export interface DownloadProgressEvent {
  toolId: string;
  pct: number;
  downloadedBytes?: number;
  totalBytes?: number;
  stage: "downloading" | "installing" | "done" | "cancelled";
  note?: string;
}

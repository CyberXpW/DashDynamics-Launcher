import { invoke } from "@tauri-apps/api/core";
import type {
  EndpointTestResult,
  LauncherConfig,
  LauncherSession,
  LauncherState,
  ToolView,
} from "./types";

export function getLauncherState(): Promise<LauncherState> {
  return invoke("launcher_get_state");
}

export function saveLauncherConfig(patch: {
  authEndpoint?: string;
  catalogUrl?: string;
  defaultInstallRoot?: string;
}): Promise<LauncherConfig> {
  return invoke("launcher_save_config", { patch });
}

export function testEndpoint(url: string): Promise<EndpointTestResult> {
  return invoke("launcher_test_endpoint", { url });
}

export function login(req: {
  email: string;
  password: string;
  endpointOverride?: string;
}): Promise<LauncherSession> {
  return invoke("launcher_login", { req });
}

export function register(req: {
  name: string;
  email: string;
  password: string;
  endpointOverride?: string;
}): Promise<LauncherSession> {
  return invoke("launcher_register", { req });
}

export function logout(): Promise<void> {
  return invoke("launcher_logout");
}

export function linkExistingTool(toolId: string, path: string): Promise<LauncherState> {
  return invoke("launcher_link_existing", { toolId, path });
}

export function installTool(req: {
  toolId: string;
  downloadUrlOverride?: string;
  installDir?: string;
  cacheDir?: string;
}): Promise<ToolView> {
  return invoke("launcher_install_tool", { req });
}

export function cancelDownload(toolId: string): Promise<void> {
  return invoke("launcher_cancel_download", { toolId });
}

export function uninstallTool(toolId: string, removeFiles: boolean): Promise<LauncherState> {
  return invoke("launcher_uninstall_tool", { toolId, removeFiles });
}

export function launchTool(toolId: string): Promise<number> {
  return invoke("launcher_launch_tool", { toolId });
}

export function openFolder(path: string): Promise<void> {
  return invoke("launcher_open_folder", { path });
}

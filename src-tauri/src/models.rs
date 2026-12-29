use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: String,
    pub name: String,
    pub email: String,
    pub plan: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherSession {
    pub token: String,
    pub user: UserProfile,
    pub endpoint: String,
    pub mode: String, // "remote" | "local"
    pub signed_in_at: String,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InstalledToolRecord {
    pub install_dir: String,
    pub exe_path: String,
    pub installed_version: String,
    pub installed_at: String,
    pub cache_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherConfig {
    pub auth_endpoint: String,
    pub catalog_url: String,
    pub default_install_root: String,
    pub tools: HashMap<String, InstalledToolRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogTool {
    pub id: String,
    pub name: String,
    pub tagline: String,
    pub description: String,
    pub version: String,
    pub status: String, // "available" | "coming_soon"
    pub category: String,
    pub accent: String,
    pub exe_names: Vec<String>,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub size_label: Option<String>,
    pub release_notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolView {
    #[serde(flatten)]
    pub catalog: CatalogTool,
    pub installed: bool,
    pub update_available: bool,
    pub running: bool,
    pub install_dir: Option<String>,
    pub exe_path: Option<String>,
    pub installed_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LauncherState {
    pub config: LauncherConfig,
    pub session: Option<LauncherSession>,
    pub tools: Vec<ToolView>,
    pub shared_data_dir: String,
}

pub fn shared_data_dir() -> Result<PathBuf, String> {
    let base = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("LOCALAPPDATA"))
        .map(PathBuf::from)
        .ok_or_else(|| "Não foi possível localizar %APPDATA%.".to_string())?;
    let dir = base.join("DashDynamics");
    std::fs::create_dir_all(&dir).map_err(|e| format!("Falha ao criar pasta DashDynamics: {e}"))?;
    Ok(dir)
}

pub fn default_install_root() -> String {
    let d_root = PathBuf::from(r"D:\DashDynamics");
    if d_root.is_dir() {
        return d_root.to_string_lossy().to_string();
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(local)
            .join("DashDynamics")
            .join("Apps")
            .to_string_lossy()
            .to_string();
    }
    r"C:\DashDynamics".to_string()
}

pub fn default_cache_dir() -> String {
    match shared_data_dir() {
        Ok(base) => base.join("cache").to_string_lossy().to_string(),
        Err(_) => r"C:\DashDynamics\cache".to_string(),
    }
}

pub fn config_path() -> Result<PathBuf, String> {
    Ok(shared_data_dir()?.join("launcher_config.json"))
}

pub fn session_path() -> Result<PathBuf, String> {
    Ok(shared_data_dir()?.join("session.json"))
}

pub fn load_config() -> Result<LauncherConfig, String> {
    let path = config_path()?;
    if !path.is_file() {
        return Ok(LauncherConfig {
            auth_endpoint: String::new(),
            catalog_url: String::new(),
            default_install_root: default_install_root(),
            tools: HashMap::new(),
        });
    }
    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Falha ao ler configuração do launcher: {e}"))?;
    let mut cfg: LauncherConfig = serde_json::from_str(&raw).unwrap_or(LauncherConfig {
        auth_endpoint: String::new(),
        catalog_url: String::new(),
        default_install_root: default_install_root(),
        tools: HashMap::new(),
    });
    if cfg.default_install_root.trim().is_empty() {
        cfg.default_install_root = default_install_root();
    }
    Ok(cfg)
}

pub fn save_config(cfg: &LauncherConfig) -> Result<(), String> {
    let path = config_path()?;
    let tmp = path.with_extension("json.part");
    let body = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Falha ao serializar configuração: {e}"))?;
    std::fs::write(&tmp, body).map_err(|e| format!("Falha ao gravar configuração: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Falha ao finalizar configuração: {e}"))?;
    Ok(())
}

pub fn load_session() -> Option<LauncherSession> {
    let path = session_path().ok()?;
    if !path.is_file() {
        return None;
    }
    let raw = std::fs::read_to_string(&path).ok()?;
    serde_json::from_str::<LauncherSession>(&raw).ok()
}

pub fn save_session(session: &LauncherSession) -> Result<(), String> {
    let path = session_path()?;
    let tmp = path.with_extension("json.part");
    let body = serde_json::to_string_pretty(session)
        .map_err(|e| format!("Falha ao serializar sessão: {e}"))?;
    std::fs::write(&tmp, body).map_err(|e| format!("Falha ao gravar sessão: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("Falha ao finalizar sessão: {e}"))?;
    Ok(())
}

pub fn clear_session() -> Result<(), String> {
    let path = session_path()?;
    if path.is_file() {
        std::fs::remove_file(&path).map_err(|e| format!("Falha ao remover sessão: {e}"))?;
    }
    Ok(())
}

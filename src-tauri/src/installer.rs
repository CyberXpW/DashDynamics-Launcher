use chrono::Utc;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex, OnceLock,
};
use sysinfo::System;
use tauri::{AppHandle, Emitter};

use crate::models::{
    default_cache_dir, load_config, load_session, save_config, shared_data_dir, CatalogTool,
    InstalledToolRecord, LauncherConfig, LauncherState, ToolView,
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static DOWNLOAD_CANCEL: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

fn cancel_map() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    DOWNLOAD_CANCEL.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn builtin_catalog() -> Vec<CatalogTool> {
    vec![
        CatalogTool {
            id: "dash-clipper".to_string(),
            name: "Dash Clipper".to_string(),
            tagline: "Estúdio unificado de cortes virais, longos, Motion Packs e Tracking".to_string(),
            description: "Editor completo para vídeos curtos e longos com recorte inteligente por IA, timeline multi-trilhas, transições estilo Filmora, tracking de objetos e publicação no YouTube.".to_string(),
            version: "0.2.0".to_string(),
            status: "available".to_string(),
            category: "Vídeo & Edição".to_string(),
            accent: "#6366f1".to_string(),
            exe_names: vec![
                "dash-clipper.exe".to_string(),
                "Dash Clipper.exe".to_string(),
            ],
            download_url: Some(
                "https://github.com/CyberXpW/DashClipper/releases/latest/download/DashClipper-win-x64.zip".to_string(),
            ),
            sha256: None,
            size_label: Some("~145 MB".to_string()),
            release_notes: vec![
                "Editor unificado (Curtos, Longos e Ao vivo em um só lugar)".to_string(),
                "Motion Packs 2x @ 30fps e 31+ transições com fades diretos".to_string(),
                "Tracking genérico estilo After Effects (CSRT + OneEuro)".to_string(),
            ],
        },
        CatalogTool {
            id: "dash-audio".to_string(),
            name: "Dash Audio Lab".to_string(),
            tagline: "Masterização, remoção de ruído e stems para voz".to_string(),
            description: "Em breve no ecossistema Dash Dynamics: limpeza de voz com IA e cadeia de plugins DSP standalone.".to_string(),
            version: "0.0.0".to_string(),
            status: "coming_soon".to_string(),
            category: "Áudio".to_string(),
            accent: "#10b981".to_string(),
            exe_names: vec!["dash-audio.exe".to_string()],
            download_url: None,
            sha256: None,
            size_label: None,
            release_notes: vec!["Em planejamento para as próximas expansões da suíte Dash.".to_string()],
        },
    ]
}

fn resolve_exe_in_dir(dir: &Path, exe_names: &[String]) -> Option<PathBuf> {
    if !dir.exists() {
        return None;
    }
    let mut candidates = Vec::new();
    for name in exe_names {
        candidates.push(dir.join(name));
        candidates.push(dir.join("bin").join(name));
        candidates.push(dir.join("src-tauri").join("target").join("release").join(name));
        candidates.push(dir.join("src-tauri").join("target").join("debug").join(name));
    }
    candidates.into_iter().find(|p| p.is_file())
}

fn find_exe_recursive(dir: &Path, exe_names: &[String]) -> Option<PathBuf> {
    fn walk(dir: &Path, exe_names: &[String]) -> Option<PathBuf> {
        let entries = match std::fs::read_dir(dir) {
            Ok(e) => e,
            Err(_) => return None,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if let Some(found) = walk(&path, exe_names) {
                    return Some(found);
                }
            } else if exe_names
                .iter()
                .any(|n| path.file_name().and_then(|s| s.to_str()) == Some(n.as_str()))
            {
                return Some(path);
            }
        }
        None
    }
    walk(dir, exe_names)
}

fn is_exe_running(sys: &System, exe_path: &Path) -> bool {
    let target = exe_path.to_string_lossy().to_lowercase();
    let fname = exe_path
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    sys.processes().values().any(|p| {
        if let Some(ep) = p.exe() {
            if ep.to_string_lossy().to_lowercase() == target {
                return true;
            }
        }
        !fname.is_empty() && p.name().to_string_lossy().to_lowercase() == fname
    })
}

pub async fn fetch_catalog(cfg: &LauncherConfig) -> Vec<CatalogTool> {
    let clean = cfg.catalog_url.trim();
    if !clean.is_empty()
        && (clean.starts_with("https://")
            || clean.starts_with("http://localhost")
            || clean.starts_with("http://127.0.0.1"))
    {
        if let Ok(client) = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(8))
            .build()
        {
            if let Ok(resp) = client.get(clean).send().await {
                if resp.status().is_success() {
                    if let Ok(list) = resp.json::<Vec<CatalogTool>>().await {
                        if !list.is_empty() {
                            return list;
                        }
                    }
                }
            }
        }
    }
    builtin_catalog()
}

pub fn build_tool_views(cfg: &LauncherConfig, catalog: Vec<CatalogTool>) -> Vec<ToolView> {
    let mut sys = System::new();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

    catalog
        .into_iter()
        .map(|cat| {
            let mut rec = cfg.tools.get(&cat.id).cloned();

            // Auto-detecta pasta irmã padrão em default_install_root (ex.: D:\DashDynamics\Dash Clipper)
            if rec.is_none() {
                let candidate_dir = PathBuf::from(&cfg.default_install_root).join(&cat.name);
                if let Some(exe) = resolve_exe_in_dir(&candidate_dir, &cat.exe_names) {
                    rec = Some(InstalledToolRecord {
                        install_dir: candidate_dir.to_string_lossy().to_string(),
                        exe_path: exe.to_string_lossy().to_string(),
                        installed_version: cat.version.clone(),
                        installed_at: String::new(),
                        cache_dir: default_cache_dir(),
                    });
                }
            }

            let valid_rec = rec.and_then(|r| {
                let ep = PathBuf::from(&r.exe_path);
                if ep.is_file() {
                    Some(r)
                } else if let Some(found) = resolve_exe_in_dir(Path::new(&r.install_dir), &cat.exe_names) {
                    Some(InstalledToolRecord {
                        exe_path: found.to_string_lossy().to_string(),
                        ..r
                    })
                } else {
                    None
                }
            });

            let installed = valid_rec.is_some();
            let running = valid_rec
                .as_ref()
                .map(|r| is_exe_running(&sys, Path::new(&r.exe_path)))
                .unwrap_or(false);
            let update_available = valid_rec
                .as_ref()
                .map(|r| cat.status == "available" && r.installed_version != cat.version && cat.download_url.is_some())
                .unwrap_or(false);

            ToolView {
                install_dir: valid_rec.as_ref().map(|r| r.install_dir.clone()),
                exe_path: valid_rec.as_ref().map(|r| r.exe_path.clone()),
                installed_version: valid_rec.as_ref().map(|r| r.installed_version.clone()),
                installed,
                update_available,
                running,
                catalog: cat,
            }
        })
        .collect()
}

#[tauri::command]
pub async fn launcher_get_state() -> Result<LauncherState, String> {
    let cfg = load_config()?;
    let session = load_session();
    let catalog = fetch_catalog(&cfg).await;
    let tools = build_tool_views(&cfg, catalog);
    let shared = shared_data_dir()?.to_string_lossy().to_string();
    Ok(LauncherState {
        config: cfg,
        session,
        tools,
        shared_data_dir: shared,
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigPatch {
    pub auth_endpoint: Option<String>,
    pub catalog_url: Option<String>,
    pub default_install_root: Option<String>,
}

#[tauri::command]
pub fn launcher_save_config(patch: ConfigPatch) -> Result<LauncherConfig, String> {
    let mut cfg = load_config()?;
    if let Some(ep) = patch.auth_endpoint {
        let clean = ep.trim().trim_end_matches('/').to_string();
        if !clean.is_empty()
            && !(clean.starts_with("https://")
                || clean.starts_with("http://localhost")
                || clean.starts_with("http://127.0.0.1"))
        {
            return Err("Auth Endpoint inválido. Use HTTPS ou localhost.".to_string());
        }
        cfg.auth_endpoint = clean;
    }
    if let Some(cu) = patch.catalog_url {
        let clean = cu.trim().to_string();
        if !clean.is_empty()
            && !(clean.starts_with("https://")
                || clean.starts_with("http://localhost")
                || clean.starts_with("http://127.0.0.1"))
        {
            return Err("Catalog URL inválida. Use HTTPS ou localhost.".to_string());
        }
        cfg.catalog_url = clean;
    }
    if let Some(root) = patch.default_install_root {
        let clean = root.trim().to_string();
        if clean.is_empty() {
            return Err("Informe uma pasta raiz válida.".to_string());
        }
        cfg.default_install_root = clean;
    }
    save_config(&cfg)?;
    Ok(cfg)
}

#[tauri::command]
pub async fn launcher_link_existing(tool_id: String, path: String) -> Result<LauncherState, String> {
    let p = PathBuf::from(path.trim());
    if !p.exists() {
        return Err("Caminho selecionado não existe.".to_string());
    }
    let mut cfg = load_config()?;
    let catalog = fetch_catalog(&cfg).await;
    let cat = catalog
        .iter()
        .find(|t| t.id == tool_id)
        .cloned()
        .ok_or_else(|| "Ferramenta não encontrada no catálogo.".to_string())?;

    let (install_dir, exe_path) = if p.is_file() {
        let parent = p
            .parent()
            .map(|x| x.to_path_buf())
            .unwrap_or_else(|| PathBuf::from(&cfg.default_install_root));
        (parent, p)
    } else {
        let exe = resolve_exe_in_dir(&p, &cat.exe_names).ok_or_else(|| {
            format!(
                "Nenhum executável ({}) encontrado dentro de {}.",
                cat.exe_names.join(" ou "),
                p.display()
            )
        })?;
        (p, exe)
    };

    cfg.tools.insert(
        tool_id,
        InstalledToolRecord {
            install_dir: install_dir.to_string_lossy().to_string(),
            exe_path: exe_path.to_string_lossy().to_string(),
            installed_version: cat.version.clone(),
            installed_at: Utc::now().to_rfc3339(),
            cache_dir: default_cache_dir(),
        },
    );
    save_config(&cfg)?;
    let tools = build_tool_views(&cfg, catalog);
    Ok(LauncherState {
        config: cfg,
        session: load_session(),
        tools,
        shared_data_dir: shared_data_dir()?.to_string_lossy().to_string(),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallToolReq {
    pub tool_id: String,
    pub download_url_override: Option<String>,
    pub install_dir: Option<String>,
    pub cache_dir: Option<String>,
}

#[tauri::command]
pub async fn launcher_install_tool(app: AppHandle, req: InstallToolReq) -> Result<ToolView, String> {
    if load_session().is_none() {
        return Err("Faça login no Dash Dynamics antes de baixar ou instalar ferramentas.".to_string());
    }
    let mut cfg = load_config()?;
    let catalog = fetch_catalog(&cfg).await;
    let cat = catalog
        .iter()
        .find(|t| t.id == req.tool_id)
        .cloned()
        .ok_or_else(|| "Ferramenta não encontrada no catálogo.".to_string())?;

    let url = req
        .download_url_override
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .or_else(|| cat.download_url.clone())
        .ok_or_else(|| {
            "Este item ainda não possui URL de download configurada no catálogo. Use 'Vincular pasta/exe local' ou configure a URL do pacote nas Configurações.".to_string()
        })?;

    if !(url.starts_with("https://")
        || url.starts_with("http://localhost")
        || url.starts_with("http://127.0.0.1"))
    {
        return Err("URL de download inválida. Use HTTPS ou localhost.".to_string());
    }

    let install_dir = req
        .install_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(&cfg.default_install_root).join(&cat.name));
    std::fs::create_dir_all(&install_dir)
        .map_err(|e| format!("Falha ao criar pasta de instalação: {e}"))?;

    let cache_dir = req
        .cache_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(default_cache_dir()));
    std::fs::create_dir_all(&cache_dir)
        .map_err(|e| format!("Falha ao criar pasta de cache: {e}"))?;

    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut m) = cancel_map().lock() {
        m.insert(cat.id.clone(), flag.clone());
    }

    let downloads_dir = shared_data_dir()?.join("downloads");
    std::fs::create_dir_all(&downloads_dir)
        .map_err(|e| format!("Falha ao criar pasta downloads/: {e}"))?;

    let is_zip = url.split('?').next().unwrap_or(&url).to_lowercase().ends_with(".zip");
    let ext = if is_zip { "zip" } else { "exe" };
    let tmp_file = downloads_dir.join(format!("{}-{}.part.{ext}", cat.id, cat.version));

    let _ = app.emit(
        "launcher://download",
        json!({
            "toolId": cat.id,
            "pct": 1,
            "downloadedBytes": 0,
            "totalBytes": 0,
            "stage": "downloading",
            "note": "Conectando ao servidor..."
        }),
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(600))
        .user_agent("DashDynamicsLauncher/0.1")
        .build()
        .map_err(|e| format!("Falha HTTP: {e}"))?;

    let mut resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Erro ao baixar pacote: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Servidor retornou HTTP {} ao baixar.", resp.status().as_u16()));
    }

    let total = resp.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut hasher = Sha256::new();
    let mut file = std::fs::File::create(&tmp_file)
        .map_err(|e| format!("Falha ao criar arquivo temporário: {e}"))?;
    let mut last_pct: i64 = -1;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Erro durante download: {e}"))?
    {
        if flag.load(Ordering::Relaxed) {
            drop(file);
            let _ = std::fs::remove_file(&tmp_file);
            if let Ok(mut m) = cancel_map().lock() {
                m.remove(&cat.id);
            }
            let _ = app.emit(
                "launcher://download",
                json!({ "toolId": cat.id, "pct": 0, "stage": "cancelled", "note": "Download cancelado." }),
            );
            return Err("Download cancelado.".to_string());
        }
        file.write_all(&chunk)
            .map_err(|e| format!("Falha ao gravar download: {e}"))?;
        hasher.update(&chunk);
        downloaded += chunk.len() as u64;
        let pct = if total > 0 {
            ((downloaded * 90) / total).min(90) as i64
        } else {
            25
        };
        if pct != last_pct {
            last_pct = pct;
            let _ = app.emit(
                "launcher://download",
                json!({
                    "toolId": cat.id,
                    "pct": pct,
                    "downloadedBytes": downloaded,
                    "totalBytes": total,
                    "stage": "downloading",
                    "note": "Baixando pacote..."
                }),
            );
        }
    }
    drop(file);
    if let Ok(mut m) = cancel_map().lock() {
        m.remove(&cat.id);
    }

    if let Some(expected) = cat.sha256.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let got = format!("{:x}", hasher.finalize());
        if !got.eq_ignore_ascii_case(expected) {
            let _ = std::fs::remove_file(&tmp_file);
            return Err("Falha de integridade (SHA-256 diferente do manifesto).".to_string());
        }
    }

    let _ = app.emit(
        "launcher://download",
        json!({ "toolId": cat.id, "pct": 94, "stage": "installing", "note": "Extraindo/instalando arquivos..." }),
    );

    let exe_path = if is_zip {
        let status = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                &format!(
                    "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
                    tmp_file.to_string_lossy().replace('\'', "''"),
                    install_dir.to_string_lossy().replace('\'', "''")
                ),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Falha ao extrair pacote .zip: {e}"))?;
        let _ = std::fs::remove_file(&tmp_file);
        if !status.success() {
            return Err("Extração do arquivo .zip falhou.".to_string());
        }
        resolve_exe_in_dir(&install_dir, &cat.exe_names)
            .or_else(|| find_exe_recursive(&install_dir, &cat.exe_names))
            .ok_or_else(|| {
                format!(
                    "Pacote extraído, mas executável ({}) não foi encontrado em {}.",
                    cat.exe_names.join(" / "),
                    install_dir.display()
                )
            })?
    } else {
        let target_exe = install_dir.join(
            cat.exe_names
                .first()
                .cloned()
                .unwrap_or_else(|| format!("{}.exe", cat.id)),
        );
        std::fs::rename(&tmp_file, &target_exe)
            .map_err(|e| format!("Falha ao mover executável para pasta de destino: {e}"))?;
        target_exe
    };

    cfg.tools.insert(
        cat.id.clone(),
        InstalledToolRecord {
            install_dir: install_dir.to_string_lossy().to_string(),
            exe_path: exe_path.to_string_lossy().to_string(),
            installed_version: cat.version.clone(),
            installed_at: Utc::now().to_rfc3339(),
            cache_dir: cache_dir.to_string_lossy().to_string(),
        },
    );
    save_config(&cfg)?;

    let _ = app.emit(
        "launcher://download",
        json!({ "toolId": cat.id, "pct": 100, "stage": "done", "note": "Instalação concluída." }),
    );

    let view = build_tool_views(&cfg, catalog)
        .into_iter()
        .find(|v| v.catalog.id == cat.id)
        .ok_or_else(|| "Ferramenta instalada não encontrada após salvar.".to_string())?;
    Ok(view)
}

#[tauri::command]
pub fn launcher_cancel_download(tool_id: String) -> Result<(), String> {
    if let Ok(m) = cancel_map().lock() {
        if let Some(flag) = m.get(&tool_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn launcher_uninstall_tool(tool_id: String, remove_files: bool) -> Result<LauncherState, String> {
    let mut cfg = load_config()?;
    if let Some(rec) = cfg.tools.remove(&tool_id) {
        save_config(&cfg)?;
        if remove_files {
            let dir = PathBuf::from(&rec.install_dir);
            let root = PathBuf::from(&cfg.default_install_root);
            if dir.starts_with(&root) && dir != root && dir.is_dir() {
                let _ = std::fs::remove_dir_all(&dir);
            }
        }
    }
    let catalog = fetch_catalog(&cfg).await;
    let tools = build_tool_views(&cfg, catalog);
    Ok(LauncherState {
        config: cfg,
        session: load_session(),
        tools,
        shared_data_dir: shared_data_dir()?.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn launcher_launch_tool(tool_id: String) -> Result<u32, String> {
    let session = load_session()
        .ok_or_else(|| "Sessão expirada ou ausente. Faça login para iniciar ferramentas Dash.".to_string())?;
    let cfg = load_config()?;
    let catalog = fetch_catalog(&cfg).await;
    let view = build_tool_views(&cfg, catalog)
        .into_iter()
        .find(|t| t.catalog.id == tool_id)
        .ok_or_else(|| "Ferramenta não encontrada.".to_string())?;

    let exe = view
        .exe_path
        .ok_or_else(|| "Ferramenta ainda não instalada ou vinculada.".to_string())?;
    let exe_p = PathBuf::from(&exe);
    if !exe_p.is_file() {
        return Err(format!("Executável não encontrado: {exe}"));
    }

    let s_path = crate::models::session_path()?;
    let mut cmd = Command::new(&exe_p);
    if let Some(parent) = exe_p.parent() {
        cmd.current_dir(parent);
    }
    if let Some(rec) = cfg.tools.get(&tool_id) {
        if !rec.cache_dir.trim().is_empty() {
            cmd.env("DASH_DYNAMICS_CACHE_DIR", rec.cache_dir.trim());
        }
    }
    cmd.env("DASH_DYNAMICS_TOKEN", &session.token)
        .env("DASH_DYNAMICS_USER", &session.user.email)
        .env("DASH_DYNAMICS_SESSION_FILE", s_path.to_string_lossy().to_string())
        .arg("--from-dash-launcher");

    let child = cmd
        .spawn()
        .map_err(|e| format!("Falha ao abrir {}: {e}", view.catalog.name))?;
    Ok(child.id())
}

#[tauri::command]
pub fn launcher_open_folder(path: String) -> Result<(), String> {
    let p = PathBuf::from(path.trim());
    let target = if p.is_file() {
        p.parent().map(|x| x.to_path_buf()).unwrap_or(p)
    } else {
        p
    };
    if !target.exists() {
        return Err("Pasta não encontrada.".to_string());
    }
    #[cfg(windows)]
    {
        Command::new("explorer")
            .arg(target)
            .spawn()
            .map_err(|e| format!("Falha ao abrir Explorer: {e}"))?;
    }
    Ok(())
}

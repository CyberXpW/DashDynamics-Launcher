use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use uuid::Uuid;

use crate::models::{clear_session, load_config, save_session, LauncherSession, UserProfile};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginReq {
    pub email: String,
    pub password: String,
    pub endpoint_override: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterReq {
    pub name: String,
    pub email: String,
    pub password: String,
    pub endpoint_override: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointTestResult {
    pub ok: bool,
    pub status: Option<u16>,
    pub latency_ms: u128,
    pub message: String,
}

fn validate_endpoint(url: &str) -> Result<String, String> {
    let clean = url.trim().trim_end_matches('/').to_string();
    if clean.is_empty() {
        return Ok(String::new());
    }
    if !(clean.starts_with("https://") || clean.starts_with("http://localhost") || clean.starts_with("http://127.0.0.1")) {
        return Err("Endpoint inválido. Use HTTPS (ou http://localhost para testes locais).".to_string());
    }
    Ok(clean)
}

fn build_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("DashDynamicsLauncher/0.1")
        .build()
        .map_err(|e| format!("Erro ao inicializar cliente HTTP: {e}"))
}

#[tauri::command]
pub async fn launcher_test_endpoint(url: String) -> Result<EndpointTestResult, String> {
    let clean = validate_endpoint(&url)?;
    if clean.is_empty() {
        return Ok(EndpointTestResult {
            ok: true,
            status: None,
            latency_ms: 0,
            message: "Modo local ativo (sem endpoint configurado).".to_string(),
        });
    }
    let client = build_client()?;
    let target = format!("{clean}/health");
    let t0 = Instant::now();
    match client.get(&target).send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let ms = t0.elapsed().as_millis();
            Ok(EndpointTestResult {
                ok: resp.status().is_success(),
                status: Some(status),
                latency_ms: ms,
                message: if resp.status().is_success() {
                    format!("Endpoint respondeu ({status}) em {ms} ms.")
                } else {
                    format!("Endpoint respondeu HTTP {status} em /health.")
                },
            })
        }
        Err(e) => Ok(EndpointTestResult {
            ok: false,
            status: None,
            latency_ms: t0.elapsed().as_millis(),
            message: format!("Falha ao conectar em {target}: {e}"),
        }),
    }
}

fn parse_remote_session(val: Value, email_fallback: &str, endpoint: &str) -> Result<LauncherSession, String> {
    let token = val
        .get("token")
        .or_else(|| val.get("accessToken"))
        .or_else(|| val.get("idToken"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Resposta do endpoint não trouxe 'token'.".to_string())?;

    let u = val.get("user").unwrap_or(&val);
    let email = u
        .get("email")
        .and_then(|v| v.as_str())
        .unwrap_or(email_fallback)
        .to_string();
    let name = u
        .get("name")
        .or_else(|| u.get("displayName"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| email.split('@').next().unwrap_or("Usuário Dash").to_string());

    let user = UserProfile {
        id: u
            .get("id")
            .or_else(|| u.get("uid"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| Uuid::new_v4().to_string()),
        name,
        email,
        plan: u
            .get("plan")
            .and_then(|v| v.as_str())
            .unwrap_or("Pro")
            .to_string(),
        avatar_url: u.get("avatarUrl").and_then(|v| v.as_str()).map(|s| s.to_string()),
    };

    Ok(LauncherSession {
        token,
        user,
        endpoint: endpoint.to_string(),
        mode: "remote".to_string(),
        signed_in_at: Utc::now().to_rfc3339(),
        expires_at: val.get("expiresAt").and_then(|v| v.as_str()).map(|s| s.to_string()),
    })
}

#[tauri::command]
pub async fn launcher_login(req: LoginReq) -> Result<LauncherSession, String> {
    let email = req.email.trim().to_lowercase();
    if !email.contains('@') || email.len() < 5 {
        return Err("Informe um e-mail válido.".to_string());
    }
    if req.password.trim().len() < 4 {
        return Err("A senha precisa ter pelo menos 4 caracteres.".to_string());
    }

    let cfg = load_config()?;
    let endpoint = validate_endpoint(req.endpoint_override.as_deref().unwrap_or(&cfg.auth_endpoint))?;

    if endpoint.is_empty() {
        let local_name = email.split('@').next().unwrap_or("Criador").to_string();
        let session = LauncherSession {
            token: format!("dd_local_{}", Uuid::new_v4().simple()),
            user: UserProfile {
                id: Uuid::new_v4().to_string(),
                name: local_name,
                email,
                plan: "Local / Endpoint pendente".to_string(),
                avatar_url: None,
            },
            endpoint: String::new(),
            mode: "local".to_string(),
            signed_in_at: Utc::now().to_rfc3339(),
            expires_at: None,
        };
        save_session(&session)?;
        return Ok(session);
    }

    let client = build_client()?;
    let resp = client
        .post(format!("{endpoint}/auth/login"))
        .json(&json!({ "email": email, "password": req.password }))
        .send()
        .await
        .map_err(|e| format!("Falha ao conectar no endpoint de login: {e}"))?;

    let status = resp.status();
    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida do servidor ({status}): {e}"))?;
    if !status.is_success() {
        let msg = val
            .get("message")
            .or_else(|| val.get("error"))
            .and_then(|v| v.as_str())
            .unwrap_or("Credenciais inválidas.");
        return Err(format!("Login recusado ({status}): {msg}"));
    }

    let session = parse_remote_session(val, &email, &endpoint)?;
    save_session(&session)?;
    Ok(session)
}

#[tauri::command]
pub async fn launcher_register(req: RegisterReq) -> Result<LauncherSession, String> {
    let name = req.name.trim().to_string();
    let email = req.email.trim().to_lowercase();
    if name.chars().count() < 2 {
        return Err("Informe seu nome (mínimo 2 caracteres).".to_string());
    }
    if !email.contains('@') || email.len() < 5 {
        return Err("Informe um e-mail válido.".to_string());
    }
    if req.password.trim().len() < 6 {
        return Err("A senha deve ter pelo menos 6 caracteres.".to_string());
    }

    let cfg = load_config()?;
    let endpoint = validate_endpoint(req.endpoint_override.as_deref().unwrap_or(&cfg.auth_endpoint))?;

    if endpoint.is_empty() {
        let session = LauncherSession {
            token: format!("dd_local_{}", Uuid::new_v4().simple()),
            user: UserProfile {
                id: Uuid::new_v4().to_string(),
                name,
                email,
                plan: "Local / Endpoint pendente".to_string(),
                avatar_url: None,
            },
            endpoint: String::new(),
            mode: "local".to_string(),
            signed_in_at: Utc::now().to_rfc3339(),
            expires_at: None,
        };
        save_session(&session)?;
        return Ok(session);
    }

    let client = build_client()?;
    let resp = client
        .post(format!("{endpoint}/auth/register"))
        .json(&json!({ "name": name, "email": email, "password": req.password }))
        .send()
        .await
        .map_err(|e| format!("Falha ao conectar no endpoint de cadastro: {e}"))?;

    let status = resp.status();
    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida do servidor ({status}): {e}"))?;
    if !status.is_success() {
        let msg = val
            .get("message")
            .or_else(|| val.get("error"))
            .and_then(|v| v.as_str())
            .unwrap_or("Cadastro não concluído.");
        return Err(format!("Erro no cadastro ({status}): {msg}"));
    }

    let session = parse_remote_session(val, &email, &endpoint)?;
    save_session(&session)?;
    Ok(session)
}

#[tauri::command]
pub fn launcher_logout() -> Result<(), String> {
    clear_session()
}

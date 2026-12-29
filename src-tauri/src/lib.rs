mod auth;
mod installer;
mod models;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            installer::launcher_get_state,
            installer::launcher_save_config,
            installer::launcher_link_existing,
            installer::launcher_install_tool,
            installer::launcher_cancel_download,
            installer::launcher_uninstall_tool,
            installer::launcher_launch_tool,
            installer::launcher_open_folder,
            auth::launcher_test_endpoint,
            auth::launcher_login,
            auth::launcher_register,
            auth::launcher_logout,
        ])
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao executar Dash Dynamics Launcher");
}

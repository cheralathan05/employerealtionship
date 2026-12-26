mod activity;
mod agent_server;
mod crypto_store;
mod hardware;

use activity::{
    drain_system_events as take_system_events, set_break_state, start_collection, stop_collection,
    take_snapshot_and_reset_bucket, ActivitySnapshot, SystemEventRecord,
};
use hardware::{
    get_hardware_inventory as read_hw_inventory,
    get_monitoring_capabilities as read_capabilities,
    get_monitoring_diagnostics as read_diagnostics,
    sample_hardware_telemetry as read_hw_sample,
    HardwareInventorySnapshot, HardwareTelemetrySample, MonitoringCapabilityReport,
    MonitoringDiagnosticsReport,
};
use crypto_store::{
    acknowledge_batches, decrypt_json, encrypt_json, enqueue_batch, list_batches,
    QueuedActivityBatch, SecureAuthVault,
};
use serde::Serialize;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MachineInfo {
    device_name: String,
    platform: String,
    os_version: String,
}

fn app_data_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))
}

#[tauri::command]
fn get_machine_info() -> MachineInfo {
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "Tekzow-Workstation".to_string());
    MachineInfo {
        device_name: host,
        platform: std::env::consts::OS.to_string(),
        os_version: std::env::consts::ARCH.to_string(),
    }
}

#[tauri::command]
fn save_secure_session(app: tauri::AppHandle, vault: SecureAuthVault) -> Result<(), String> {
    let dir = app_data_path(&app)?;
    encrypt_json(&dir, "auth_vault.enc", &vault)
}

#[tauri::command]
fn load_secure_session(app: tauri::AppHandle) -> Result<Option<SecureAuthVault>, String> {
    let dir = app_data_path(&app)?;
    decrypt_json(&dir, "auth_vault.enc")
}

#[tauri::command]
fn clear_secure_session(app: tauri::AppHandle) -> Result<(), String> {
    let dir = app_data_path(&app)?;
    let path = dir.join("auth_vault.enc");
    if path.exists() {
        std::fs::remove_file(path).map_err(|e| format!("Failed to clear vault: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn start_activity_collector() {
    start_collection();
}

#[tauri::command]
fn stop_activity_collector() {
    stop_collection();
}

#[tauri::command]
fn set_collector_break_state(on_break: bool) {
    set_break_state(on_break);
}

#[tauri::command]
fn sample_activity_snapshot() -> ActivitySnapshot {
    take_snapshot_and_reset_bucket()
}

#[tauri::command]
fn get_system_telemetry() -> HardwareTelemetrySample {
    read_hw_sample()
}

#[tauri::command]
fn get_hardware_inventory() -> HardwareInventorySnapshot {
    read_hw_inventory()
}

#[tauri::command]
fn sample_hardware_telemetry() -> HardwareTelemetrySample {
    read_hw_sample()
}

#[tauri::command]
fn get_monitoring_capabilities() -> Vec<MonitoringCapabilityReport> {
    read_capabilities()
}

#[tauri::command]
fn get_monitoring_diagnostics() -> MonitoringDiagnosticsReport {
    read_diagnostics()
}

#[tauri::command]
fn drain_system_events() -> Vec<SystemEventRecord> {
    take_system_events()
}

#[tauri::command]
fn enqueue_offline_batch(
    app: tauri::AppHandle,
    batch: QueuedActivityBatch,
) -> Result<usize, String> {
    let dir = app_data_path(&app)?;
    enqueue_batch(&dir, batch)
}

#[tauri::command]
fn get_offline_queue(app: tauri::AppHandle) -> Result<Vec<QueuedActivityBatch>, String> {
    let dir = app_data_path(&app)?;
    list_batches(&dir)
}

#[tauri::command]
fn acknowledge_offline_batches(
    app: tauri::AppHandle,
    batch_ids: Vec<String>,
) -> Result<usize, String> {
    let dir = app_data_path(&app)?;
    acknowledge_batches(&dir, &batch_ids)
}

#[tauri::command]
fn save_portal_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let dir = app_data_path(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    std::fs::write(dir.join("portal_url.txt"), url.trim())
        .map_err(|e| format!("Failed to save portal URL: {e}"))
}

#[tauri::command]
fn load_portal_url(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let dir = app_data_path(&app)?;
    let path = dir.join("portal_url.txt");
    if !path.exists() {
        return Ok(None);
    }
    let content = std::fs::read_to_string(path)
        .map_err(|e| format!("Failed to read portal URL: {e}"))?;
    let trimmed = content.trim().to_string();
    Ok(if trimmed.is_empty() { None } else { Some(trimmed) })
}

#[tauri::command]
fn sync_agent_runtime_state(state: agent_server::RuntimeStatusUpdate) {
    agent_server::update_runtime_status(state);
}

#[tauri::command]
fn get_installation_id(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app_data_path(&app)?;
    Ok(agent_server::init_installation_id(&dir))
}

fn build_tray_icon() -> Image<'static> {
    // 32x32 Tekzow royal blue badge with subtle dark border
    let mut rgba = vec![0u8; 32 * 32 * 4];
    for y in 0..32 {
        for x in 0..32 {
            let idx = (y * 32 + x) * 4;
            let is_border = x < 2 || x >= 30 || y < 2 || y >= 30;
            if is_border {
                rgba[idx] = 29;
                rgba[idx + 1] = 78;
                rgba[idx + 2] = 216;
                rgba[idx + 3] = 255;
            } else {
                rgba[idx] = 37;
                rgba[idx + 1] = 99;
                rgba[idx + 2] = 235;
                rgba[idx + 3] = 255;
            }
        }
    }
    Image::new_owned(rgba, 32, 32)
}

#[cfg(target_os = "windows")]
fn register_tekzow_protocol() {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let Ok(exe_path) = std::env::current_exe() else {
        return;
    };
    let exe_str = exe_path.to_string_lossy();
    let icon_val = format!("\"{exe_str}\",0");
    let cmd_val = format!("\"{exe_str}\" \"%1\"");
    let entries: &[(&str, &str, &str)] = &[
        (r"HKCU\Software\Classes\tekzow", "", "URL:Tekzow Desktop Protocol"),
        (r"HKCU\Software\Classes\tekzow", "URL Protocol", ""),
        (r"HKCU\Software\Classes\tekzow\DefaultIcon", "", &icon_val),
        (r"HKCU\Software\Classes\tekzow\shell\open\command", "", &cmd_val),
    ];
    for (key, value_name, data) in entries {
        let mut cmd = std::process::Command::new("reg.exe");
        cmd.arg("add").arg(key);
        if value_name.is_empty() {
            cmd.arg("/ve");
        } else {
            cmd.args(["/v", value_name]);
        }
        cmd.args(["/t", "REG_SZ", "/d", data, "/f"])
            .creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.status();
    }
}

#[cfg(not(target_os = "windows"))]
fn register_tekzow_protocol() {}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            register_tekzow_protocol();
            if let Ok(dir) = app_data_path(app.handle()) {
                agent_server::init_installation_id(&dir);
            }
            agent_server::spawn_agent_server();

            let open_item = MenuItem::with_id(app, "open", "Open Tekzow Portal", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Tekzow", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &quit_item])?;

            let icon = app
                .default_window_icon()
                .map(|i| Image::new_owned(i.rgba().to_vec(), i.width(), i.height()))
                .unwrap_or_else(build_tray_icon);

            TrayIconBuilder::new()
                .icon(icon)
                .menu(&menu)
                .tooltip("Tekzow Workforce — Native Tracker")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        stop_collection();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_machine_info,
            save_secure_session,
            load_secure_session,
            clear_secure_session,
            start_activity_collector,
            stop_activity_collector,
            set_collector_break_state,
            sample_activity_snapshot,
            get_system_telemetry,
            get_hardware_inventory,
            sample_hardware_telemetry,
            get_monitoring_capabilities,
            get_monitoring_diagnostics,
            drain_system_events,
            enqueue_offline_batch,
            get_offline_queue,
            acknowledge_offline_batches,
            save_portal_url,
            load_portal_url,
            sync_agent_runtime_state,
            get_installation_id
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tekzow Desktop application");
}

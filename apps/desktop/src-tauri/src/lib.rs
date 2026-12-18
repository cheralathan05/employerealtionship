mod activity;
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
use tauri::Manager;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            acknowledge_offline_batches
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tekzow Desktop application");
}

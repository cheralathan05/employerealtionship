use crate::activity::{
    current_lifecycle_state, drain_system_events, get_idle_threshold_seconds,
    hook_permission_lost, is_collecting, peek_live_activity, set_break_state,
    set_idle_threshold_seconds, start_collection, stop_collection,
    take_snapshot_and_reset_bucket,
};
use crate::hardware::{
    get_hardware_inventory, get_monitoring_capabilities, get_monitoring_diagnostics,
    sample_hardware_telemetry,
};
use rand::RngCore;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::{Mutex, OnceLock};

#[derive(Default, Clone)]
pub struct RuntimeStatus {
    pub authenticated: bool,
    pub employee_id: Option<String>,
    pub device_id: Option<String>,
    pub backend_connected: bool,
    pub last_heartbeat_at: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatusUpdate {
    pub authenticated: bool,
    pub employee_id: Option<String>,
    pub device_id: Option<String>,
    pub backend_connected: bool,
    pub last_heartbeat_at: Option<String>,
    pub last_error: Option<String>,
}

static RUNTIME_STATUS: OnceLock<Mutex<RuntimeStatus>> = OnceLock::new();
static INSTALLATION_ID: OnceLock<String> = OnceLock::new();

fn status_lock() -> &'static Mutex<RuntimeStatus> {
    RUNTIME_STATUS.get_or_init(|| Mutex::new(RuntimeStatus::default()))
}

fn generate_uuid_v4() -> String {
    let mut b = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]
    )
}

pub fn init_installation_id(app_data_dir: &Path) -> String {
    INSTALLATION_ID
        .get_or_init(|| {
            let file_path = app_data_dir.join("installation_id.txt");
            if let Ok(existing) = std::fs::read_to_string(&file_path) {
                let trimmed = existing.trim().to_string();
                if trimmed.len() >= 16 {
                    return trimmed;
                }
            }
            let created = generate_uuid_v4();
            let _ = std::fs::create_dir_all(app_data_dir);
            let _ = std::fs::write(&file_path, &created);
            created
        })
        .clone()
}

pub fn get_installation_id() -> String {
    INSTALLATION_ID
        .get()
        .cloned()
        .unwrap_or_else(|| "uninitialized".to_string())
}

pub fn update_runtime_status(next: RuntimeStatusUpdate) {
    if let Ok(mut guard) = status_lock().lock() {
        guard.authenticated = next.authenticated;
        guard.employee_id = next.employee_id;
        guard.device_id = next.device_id;
        guard.backend_connected = next.backend_connected;
        guard.last_heartbeat_at = next.last_heartbeat_at;
        guard.last_error = next.last_error;
    }
}

fn read_runtime_status() -> RuntimeStatus {
    status_lock()
        .lock()
        .map(|g| g.clone())
        .unwrap_or_default()
}

pub const CANDIDATE_PORTS: [u16; 4] = [43112, 43113, 43114, 43111];
static BOUND_PORT: OnceLock<u16> = OnceLock::new();

pub fn get_bound_port() -> u16 {
    BOUND_PORT.get().copied().unwrap_or(CANDIDATE_PORTS[0])
}

pub fn spawn_agent_server() {
    std::thread::spawn(|| {
        let mut bound: Option<(u16, TcpListener)> = None;
        for port in CANDIDATE_PORTS {
            match TcpListener::bind(("127.0.0.1", port)) {
                Ok(l) => {
                    bound = Some((port, l));
                    break;
                }
                Err(e) => {
                    eprintln!("[tekzow-agent] Port {port} unavailable: {e}");
                }
            }
        }
        let Some((port, listener)) = bound else {
            eprintln!("[tekzow-agent] Could not bind any candidate port ({CANDIDATE_PORTS:?})");
            return;
        };
        let _ = BOUND_PORT.set(port);
        eprintln!("[tekzow-agent] Listening on 127.0.0.1:{port}");
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || {
                handle_connection(stream);
            });
        }
    });
}

fn is_allowed_origin(origin: &str) -> bool {
    let lower = origin.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    lower.starts_with("http://localhost:")
        || lower == "http://localhost"
        || lower.starts_with("http://127.0.0.1:")
        || lower == "http://127.0.0.1"
        || lower.starts_with("https://localhost:")
        || lower == "tauri://localhost"
        || lower == "http://tauri.localhost"
        || (lower.starts_with("https://") && lower.ends_with(".onrender.com"))
}

fn handle_connection(mut stream: TcpStream) {
    let mut buf = [0u8; 16384];
    let n = match stream.read(&mut buf) {
        Ok(n) if n > 0 => n,
        _ => return,
    };
    let req = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let raw_path = parts.next().unwrap_or("/");
    let path = raw_path.split('?').next().unwrap_or("/");

    let mut origin_header: Option<String> = None;
    for line in lines {
        if line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.trim().eq_ignore_ascii_case("origin") {
                origin_header = Some(v.trim().to_string());
            }
        }
    }

    let origin_str = origin_header.as_deref().unwrap_or("");
    if !is_allowed_origin(origin_str) {
        let forbidden = json!({ "ok": false, "error": "Origin not allowed" }).to_string();
        write_response(&mut stream, 403, &forbidden, None);
        return;
    }

    let allowed_cors_origin = if origin_str.is_empty() {
        None
    } else {
        Some(origin_str)
    };

    if method == "OPTIONS" {
        write_response(&mut stream, 204, "", allowed_cors_origin);
        return;
    }

    let body_str = req.split("\r\n\r\n").nth(1).unwrap_or("").trim();
    let body_json: Value = if body_str.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(body_str).unwrap_or(Value::Null)
    };

    let rt = read_runtime_status();
    let installation_id = get_installation_id();

    let (status, payload): (u16, Value) = match (method, path) {
        ("GET", "/health") => (
            200,
            json!({
                "ok": true,
                "installed": true,
                "appId": "com.tekzow.workforce.desktop",
                "appName": "Tekzow Desktop",
                "source": "tekzow-tauri-native",
                "protocolVersion": "2",
                "port": get_bound_port(),
                "installationId": installation_id,
                "processState": "RUNNING",
                "authenticated": rt.authenticated,
                "employeeId": rt.employee_id,
                "deviceId": rt.device_id,
                "backendConnected": rt.backend_connected,
                "lastHeartbeatAt": rt.last_heartbeat_at,
                "lastError": rt.last_error,
                "collecting": is_collecting(),
                "lifecycleState": current_lifecycle_state(),
                "permissionLost": hook_permission_lost(),
                "appVersion": env!("CARGO_PKG_VERSION"),
            }),
        ),
        ("POST", "/handshake") => {
            let challenge = body_json
                .get("challenge")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            if challenge.len() < 8 || challenge.len() > 128 {
                (
                    400,
                    json!({ "ok": false, "error": "Invalid handshake challenge" }),
                )
            } else {
                (
                    200,
                    json!({
                        "ok": true,
                        "challenge": challenge,
                        "source": "tekzow-tauri-native",
                        "appId": "com.tekzow.workforce.desktop",
                        "appName": "Tekzow Desktop",
                        "protocolVersion": "2",
                        "port": get_bound_port(),
                        "appVersion": env!("CARGO_PKG_VERSION"),
                        "installationId": installation_id,
                        "processState": "RUNNING",
                        "authenticated": rt.authenticated,
                        "employeeId": rt.employee_id,
                        "deviceId": rt.device_id,
                        "backendConnected": rt.backend_connected,
                        "lastHeartbeatAt": rt.last_heartbeat_at,
                        "lastError": rt.last_error,
                        "collecting": is_collecting(),
                        "lifecycleState": current_lifecycle_state(),
                        "permissionLost": hook_permission_lost(),
                    }),
                )
            }
        }
        ("POST", "/collector/start") => {
            if let Some(secs) = body_json
                .get("idleThresholdSeconds")
                .and_then(|v| v.as_u64())
            {
                set_idle_threshold_seconds(secs);
            }
            start_collection();
            (
                200,
                json!({
                    "ok": true,
                    "collecting": is_collecting(),
                    "idleThresholdSeconds": get_idle_threshold_seconds(),
                    "lifecycleState": current_lifecycle_state(),
                }),
            )
        }
        ("POST", "/collector/threshold") => {
            if let Some(secs) = body_json
                .get("idleThresholdSeconds")
                .and_then(|v| v.as_u64())
            {
                set_idle_threshold_seconds(secs);
            }
            (
                200,
                json!({
                    "ok": true,
                    "idleThresholdSeconds": get_idle_threshold_seconds(),
                }),
            )
        }
        ("POST", "/collector/stop") => {
            stop_collection();
            (
                200,
                json!({
                    "ok": true,
                    "collecting": is_collecting(),
                    "lifecycleState": current_lifecycle_state(),
                }),
            )
        }
        ("POST", "/collector/break") => {
            let on_break = body_json
                .get("onBreak")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            set_break_state(on_break);
            (
                200,
                json!({
                    "ok": true,
                    "onBreak": on_break,
                    "lifecycleState": current_lifecycle_state(),
                }),
            )
        }
        ("POST", "/collector/sample") => {
            if let Some(secs) = body_json
                .get("idleThresholdSeconds")
                .and_then(|v| v.as_u64())
            {
                set_idle_threshold_seconds(secs);
            }
            let snap = take_snapshot_and_reset_bucket();
            let os_events = snap.keyboard_count
                + snap.mouse_click_count
                + snap.mouse_movement_count
                + snap.mouse_scroll_count;
            (
                200,
                json!({
                    "rawInputActive": true,
                    "keyboardCount": snap.keyboard_count,
                    "mouseClickCount": snap.mouse_click_count,
                    "mouseMovementCount": snap.mouse_movement_count,
                    "mouseScrollCount": snap.mouse_scroll_count,
                    "osInputEvents": os_events,
                    "secondsSinceLastInput": snap.seconds_since_last_input,
                    "lastInputAtMs": snap.last_input_at_ms,
                    "monotonicElapsedMs": snap.monotonic_elapsed_ms,
                    "activeSeconds": snap.active_seconds,
                    "idleSeconds": snap.idle_seconds,
                    "unclassifiedSeconds": snap.unclassified_seconds,
                    "sessionActiveSeconds": snap.session_active_seconds,
                    "sessionIdleSeconds": snap.session_idle_seconds,
                    "sessionUnclassifiedSeconds": snap.session_unclassified_seconds,
                    "idleThresholdSeconds": snap.idle_threshold_seconds,
                    "currentState": snap.current_state,
                    "verificationStatus": snap.verification_status,
                    "openInterval": snap.open_interval,
                    "intervals": snap.intervals,
                    "isCollecting": snap.is_collecting,
                    "isOnBreak": snap.is_on_break,
                    "permissionLost": snap.permission_lost,
                    "isScreenLocked": snap.is_device_locked,
                    "batteryPercent": snap.battery_percent,
                    "isCharging": snap.is_charging,
                    "displayCount": snap.monitor_count,
                    "systemUptimeSeconds": snap.system_uptime_seconds,
                    "isDisplaySleeping": snap.is_display_sleeping,
                    "isSystemSuspended": snap.is_system_suspended,
                    "clockDriftMs": snap.clock_drift_ms,
                    "activeAppName": snap.active_app_name,
                    "appUsages": snap.app_usages,
                }),
            )
        }
        ("GET", "/inventory") => (200, json!(get_hardware_inventory())),
        ("GET", "/capabilities") => (200, json!(get_monitoring_capabilities())),
        ("GET", "/live-status") => (200, json!(peek_live_activity())),
        ("GET", "/telemetry") => {
            let mut val = json!(sample_hardware_telemetry());
            let live = peek_live_activity();
            if let Some(obj) = val.as_object_mut() {
                obj.insert("rawInputActive".to_string(), json!(live.raw_input_active));
                obj.insert("isCollecting".to_string(), json!(live.is_collecting));
                obj.insert("isOnBreak".to_string(), json!(live.is_on_break));
                obj.insert("permissionLost".to_string(), json!(live.permission_lost));
                obj.insert("isScreenLocked".to_string(), json!(live.is_screen_locked));
                obj.insert("isDisplaySleeping".to_string(), json!(live.is_display_sleeping));
                obj.insert("keyboardCount".to_string(), json!(live.keyboard_count));
                obj.insert("mouseClickCount".to_string(), json!(live.mouse_click_count));
                obj.insert("mouseMovementCount".to_string(), json!(live.mouse_movement_count));
                obj.insert("mouseScrollCount".to_string(), json!(live.mouse_scroll_count));
                obj.insert(
                    "secondsSinceLastInput".to_string(),
                    json!(live.seconds_since_last_input),
                );
                obj.insert("lastInputAtMs".to_string(), json!(live.last_input_at_ms));
                obj.insert(
                    "idleThresholdSeconds".to_string(),
                    json!(live.idle_threshold_seconds),
                );
                obj.insert("currentState".to_string(), json!(live.current_state));
                obj.insert(
                    "verificationStatus".to_string(),
                    json!(live.verification_status),
                );
                obj.insert(
                    "sessionActiveSeconds".to_string(),
                    json!(live.session_active_seconds),
                );
                obj.insert(
                    "sessionIdleSeconds".to_string(),
                    json!(live.session_idle_seconds),
                );
                obj.insert(
                    "sessionUnclassifiedSeconds".to_string(),
                    json!(live.session_unclassified_seconds),
                );
                obj.insert("openInterval".to_string(), json!(live.open_interval));
                obj.insert("activeAppName".to_string(), json!(live.active_app_name));
            }
            (200, val)
        }
        ("GET", "/diagnostics") => (200, json!(get_monitoring_diagnostics())),
        ("GET", "/events") => (200, json!(drain_system_events())),
        _ => (404, json!({ "error": "Not found" })),
    };

    let json_body = serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
    write_response(&mut stream, status, &json_body, allowed_cors_origin);
}

fn write_response(stream: &mut TcpStream, status: u16, body: &str, cors_origin: Option<&str>) {
    let reason = match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        _ => "Internal Server Error",
    };
    let cors_line = match cors_origin {
        Some(origin) => format!("Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\n"),
        None => String::new(),
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: application/json\r\n\
         Content-Length: {len}\r\n\
         {cors_line}\
         Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type, Access-Control-Request-Private-Network\r\n\
         Access-Control-Allow-Private-Network: true\r\n\
         Connection: close\r\n\r\n{body}",
        len = body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

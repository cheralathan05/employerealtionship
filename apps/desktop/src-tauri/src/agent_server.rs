use crate::activity::{
    current_lifecycle_state, drain_system_events, hook_permission_lost, is_collecting,
    set_break_state, start_collection, stop_collection, take_snapshot_and_reset_bucket,
};
use crate::hardware::{
    get_hardware_inventory, get_monitoring_capabilities, get_monitoring_diagnostics,
    sample_hardware_telemetry,
};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};

pub fn spawn_agent_server() {
    std::thread::spawn(|| {
        let listener = match TcpListener::bind("127.0.0.1:43111") {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[tekzow-agent] Could not bind 127.0.0.1:43111: {e}");
                return;
            }
        };
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || {
                handle_connection(stream);
            });
        }
    });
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

    if method == "OPTIONS" {
        write_response(&mut stream, 204, "");
        return;
    }

    let body_str = req.split("\r\n\r\n").nth(1).unwrap_or("").trim();
    let body_json: Value = if body_str.is_empty() {
        Value::Null
    } else {
        serde_json::from_str(body_str).unwrap_or(Value::Null)
    };

    let (status, payload): (u16, Value) = match (method, path) {
        ("GET", "/health") => (
            200,
            json!({
                "ok": true,
                "source": "tekzow-tauri-native",
                "collecting": is_collecting(),
                "lifecycleState": current_lifecycle_state(),
                "permissionLost": hook_permission_lost(),
                "appVersion": env!("CARGO_PKG_VERSION"),
            }),
        ),
        ("POST", "/collector/start") => {
            start_collection();
            (
                200,
                json!({
                    "ok": true,
                    "collecting": is_collecting(),
                    "lifecycleState": current_lifecycle_state(),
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
                    "monotonicElapsedMs": snap.monotonic_elapsed_ms,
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
        ("GET", "/telemetry") => (200, json!(sample_hardware_telemetry())),
        ("GET", "/diagnostics") => (200, json!(get_monitoring_diagnostics())),
        ("GET", "/events") => (200, json!(drain_system_events())),
        _ => (404, json!({ "error": "Not found" })),
    };

    let json_body = serde_json::to_string(&payload).unwrap_or_else(|_| "{}".to_string());
    write_response(&mut stream, status, &json_body);
}

fn write_response(stream: &mut TcpStream, status: u16, body: &str) {
    let reason = match status {
        200 => "OK",
        204 => "No Content",
        404 => "Not Found",
        _ => "Internal Server Error",
    };
    let resp = format!(
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: application/json\r\n\
         Content-Length: {len}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type\r\n\
         Access-Control-Allow-Private-Network: true\r\n\
         Connection: close\r\n\r\n{body}",
        len = body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

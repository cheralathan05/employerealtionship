use crate::activity::{
    current_active_app, current_clock_drift_ms, current_display_sleeping, current_last_error,
    current_lifecycle_state, current_screen_locked, hook_permission_lost, hooks_active,
    is_collecting,
};
use serde::Serialize;
use std::net::{SocketAddr, TcpStream};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

static PREV_CPU: OnceLock<Mutex<(u64, u64, u64)>> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkAdapterSummary {
    pub name: String,
    pub r#type: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareInventorySnapshot {
    pub hostname: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub windows_edition: Option<String>,
    pub windows_version: Option<String>,
    pub windows_build: Option<String>,
    pub architecture: String,
    pub cpu_manufacturer: Option<String>,
    pub cpu_model: Option<String>,
    pub cpu_cores: Option<u32>,
    pub logical_processors: u32,
    pub ram_total_mb: Option<u32>,
    pub display_count: u32,
    pub primary_resolution: Option<String>,
    pub refresh_rate_hz: Option<u32>,
    pub battery_present: Option<bool>,
    pub battery_health_pct: Option<u8>,
    pub network_adapters: Vec<NetworkAdapterSummary>,
    pub active_interface: Option<String>,
    pub boot_time_at: Option<String>,
    pub app_version: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareTelemetrySample {
    pub cpu_usage_pct: Option<f32>,
    pub ram_total_mb: Option<u32>,
    pub ram_available_mb: Option<u32>,
    pub ram_used_mb: Option<u32>,
    pub ram_usage_pct: Option<f32>,
    pub system_uptime_seconds: Option<u64>,
    pub battery_present: Option<bool>,
    pub battery_percent: Option<u8>,
    pub battery_health_pct: Option<u8>,
    pub is_charging: Option<bool>,
    pub ac_connected: Option<bool>,
    pub power_status: String,
    pub remaining_battery_min: Option<u32>,
    pub display_count: u32,
    pub primary_resolution: Option<String>,
    pub refresh_rate_hz: Option<u32>,
    pub is_display_sleeping: bool,
    pub is_screen_locked: bool,
    pub network_connected: bool,
    pub internet_reachable: bool,
    pub active_interface: Option<String>,
    pub connection_type: String,
    pub clock_drift_ms: i64,
    pub timezone_name: Option<String>,
    pub active_app_name: Option<String>,
    pub status: String,
    pub source: String,
    pub collected_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringDiagnosticsReport {
    pub lifecycle_state: String,
    pub hooks_active: bool,
    pub permission_lost: bool,
    pub last_error: Option<String>,
    pub checked_at: String,
}

fn probe_internet_connectivity() -> bool {
    let addrs: [SocketAddr; 2] = [
        "1.1.1.1:53".parse().unwrap(),
        "8.8.8.8:53".parse().unwrap(),
    ];
    addrs
        .iter()
        .any(|addr| TcpStream::connect_timeout(addr, Duration::from_millis(600)).is_ok())
}

pub fn get_monitoring_diagnostics() -> MonitoringDiagnosticsReport {
    MonitoringDiagnosticsReport {
        lifecycle_state: current_lifecycle_state(),
        hooks_active: hooks_active(),
        permission_lost: hook_permission_lost(),
        last_error: current_last_error(),
        checked_at: now_iso_utc(),
    }
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringCapabilityReport {
    pub capability: String,
    pub status: String,
    pub detail: String,
    pub checked_at: String,
}

fn now_iso_utc() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Seconds since epoch formatted cleanly as ISO-8601 when needed via chrono-free helper
    format_unix_iso(secs)
}

fn format_unix_iso(epoch_secs: u64) -> String {
    let days = (epoch_secs / 86400) as i64;
    let rem = epoch_secs % 86400;
    let hh = rem / 3600;
    let mm = (rem % 3600) / 60;
    let ss = rem % 60;
    // Civil from days (Howard Hinnant algorithm)
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let yr = y + if m <= 2 { 1 } else { 0 };
    format!("{yr:04}-{m:02}-{d:02}T{hh:02}:{mm:02}:{ss:02}.000Z")
}

#[cfg(target_os = "windows")]
mod win_hw {
    use super::*;
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::Graphics::Gdi::{EnumDisplaySettingsW, DEVMODEW, ENUM_CURRENT_SETTINGS};
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ,
    };
    use windows_sys::Win32::System::SystemInformation::{
        GetSystemInfo, GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX, SYSTEM_INFO,
    };
    use windows_sys::Win32::System::Threading::GetSystemTimes;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CMONITORS};

    fn read_reg_sz(subkey: &str, value_name: &str) -> Option<String> {
        unsafe {
            let sub_w: Vec<u16> = subkey.encode_utf16().chain(std::iter::once(0)).collect();
            let val_w: Vec<u16> = value_name.encode_utf16().chain(std::iter::once(0)).collect();
            let mut hkey: HKEY = 0 as _;
            if RegOpenKeyExW(HKEY_LOCAL_MACHINE, sub_w.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
                return None;
            }
            let mut buf = [0u16; 256];
            let mut size = (buf.len() * 2) as u32;
            let mut kind: u32 = 0;
            let rc = RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                std::ptr::null_mut(),
                &mut kind,
                buf.as_mut_ptr() as *mut u8,
                &mut size,
            );
            RegCloseKey(hkey);
            if rc != 0 || kind != REG_SZ {
                return None;
            }
            let len = (size as usize / 2).min(buf.len());
            let s = String::from_utf16_lossy(&buf[..len])
                .trim_end_matches('\0')
                .trim()
                .to_string();
            if s.is_empty() {
                None
            } else {
                Some(s)
            }
        }
    }

    fn filetime_to_u64(ft: FILETIME) -> u64 {
        ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
    }

    pub fn sample_cpu_pct() -> Option<f32> {
        unsafe {
            let mut idle: FILETIME = std::mem::zeroed();
            let mut kernel: FILETIME = std::mem::zeroed();
            let mut user: FILETIME = std::mem::zeroed();
            if GetSystemTimes(&mut idle, &mut kernel, &mut user) == 0 {
                return None;
            }
            let i = filetime_to_u64(idle);
            let k = filetime_to_u64(kernel);
            let u = filetime_to_u64(user);

            let slot = PREV_CPU.get_or_init(|| Mutex::new((i, k, u)));
            if let Ok(mut guard) = slot.lock() {
                let (pi, pk, pu) = *guard;
                *guard = (i, k, u);
                let di = i.saturating_sub(pi);
                let dk = k.saturating_sub(pk);
                let du = u.saturating_sub(pu);
                let total = dk + du;
                if total == 0 {
                    return Some(0.0);
                }
                let busy = total.saturating_sub(di);
                let pct = ((busy as f64 / total as f64) * 100.0).clamp(0.0, 100.0);
                return Some((pct * 10.0).round() as f32 / 10.0);
            }
            None
        }
    }

    pub fn sample_memory() -> (Option<u32>, Option<u32>, Option<u32>, Option<f32>) {
        unsafe {
            let mut mem: MEMORYSTATUSEX = std::mem::zeroed();
            mem.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
            if GlobalMemoryStatusEx(&mut mem) == 0 {
                return (None, None, None, None);
            }
            let total_mb = (mem.ullTotalPhys / (1024 * 1024)) as u32;
            let avail_mb = (mem.ullAvailPhys / (1024 * 1024)) as u32;
            let used_mb = total_mb.saturating_sub(avail_mb);
            let pct = mem.dwMemoryLoad as f32;
            (Some(total_mb), Some(avail_mb), Some(used_mb), Some(pct))
        }
    }

    pub fn sample_display() -> (u32, Option<String>, Option<u32>) {
        unsafe {
            let count = GetSystemMetrics(SM_CMONITORS).max(1) as u32;
            let mut dm: DEVMODEW = std::mem::zeroed();
            dm.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
            if EnumDisplaySettingsW(std::ptr::null(), ENUM_CURRENT_SETTINGS, &mut dm) != 0 {
                let res = Some(format!("{}x{}", dm.dmPelsWidth, dm.dmPelsHeight));
                let hz = if dm.dmDisplayFrequency > 1 {
                    Some(dm.dmDisplayFrequency)
                } else {
                    None
                };
                (count, res, hz)
            } else {
                (count, None, None)
            }
        }
    }

    pub fn sample_power() -> (
        Option<bool>,
        Option<u8>,
        Option<bool>,
        Option<bool>,
        String,
        Option<u32>,
    ) {
        unsafe {
            let mut sps: SYSTEM_POWER_STATUS = std::mem::zeroed();
            if GetSystemPowerStatus(&mut sps) == 0 {
                return (None, None, None, None, "UNKNOWN".to_string(), None);
            }
            let battery_present = (sps.BatteryFlag & 128) == 0;
            let ac_connected = match sps.ACLineStatus {
                1 => Some(true),
                0 => Some(false),
                _ => None,
            };
            let pct = if battery_present && sps.BatteryLifePercent <= 100 {
                Some(sps.BatteryLifePercent)
            } else {
                None
            };
            let charging = if !battery_present {
                None
            } else {
                Some(sps.ACLineStatus == 1 || (sps.BatteryFlag & 8) != 0)
            };
            let remaining_min = if battery_present && sps.BatteryLifeTime != u32::MAX {
                Some(sps.BatteryLifeTime / 60)
            } else {
                None
            };
            let status = if !battery_present {
                "AC_DESKTOP".to_string()
            } else if charging == Some(true) {
                "CHARGING".to_string()
            } else if sps.BatteryLifePercent <= 5 || (sps.BatteryFlag & 4) != 0 {
                "CRITICAL_BATTERY".to_string()
            } else if sps.BatteryLifePercent <= 15 || (sps.BatteryFlag & 2) != 0 {
                "LOW_BATTERY".to_string()
            } else {
                "DISCHARGING".to_string()
            };
            (
                Some(battery_present),
                pct,
                charging,
                ac_connected,
                status,
                remaining_min,
            )
        }
    }

    pub fn collect_inventory() -> HardwareInventorySnapshot {
        let host = std::env::var("COMPUTERNAME")
            .unwrap_or_else(|_| "Windows-Workstation".to_string());
        let mut sys_info: SYSTEM_INFO = unsafe { std::mem::zeroed() };
        unsafe { GetSystemInfo(&mut sys_info) };
        let logical = sys_info.dwNumberOfProcessors.max(1);
        let (ram_total_mb, _, _, _) = sample_memory();
        let (display_count, primary_resolution, refresh_rate_hz) = sample_display();
        let (battery_present, _, _, _, _, _) = sample_power();
        let uptime = unsafe { GetTickCount64() / 1000 };
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let boot_time_at = if now_secs > uptime {
            Some(format_unix_iso(now_secs - uptime))
        } else {
            None
        };

        HardwareInventorySnapshot {
            hostname: host,
            manufacturer: read_reg_sz("HARDWARE\\DESCRIPTION\\System\\BIOS", "SystemManufacturer"),
            model: read_reg_sz("HARDWARE\\DESCRIPTION\\System\\BIOS", "SystemProductName"),
            windows_edition: read_reg_sz(
                "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion",
                "ProductName",
            ),
            windows_version: read_reg_sz(
                "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion",
                "DisplayVersion",
            ),
            windows_build: read_reg_sz(
                "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion",
                "CurrentBuildNumber",
            ),
            architecture: std::env::consts::ARCH.to_string(),
            cpu_manufacturer: read_reg_sz(
                "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0",
                "VendorIdentifier",
            ),
            cpu_model: read_reg_sz(
                "HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0",
                "ProcessorNameString",
            ),
            cpu_cores: std::thread::available_parallelism()
                .ok()
                .map(|n| (n.get() / 2).max(1) as u32),
            logical_processors: logical,
            ram_total_mb,
            display_count,
            primary_resolution,
            refresh_rate_hz,
            battery_present,
            battery_health_pct: None,
            network_adapters: vec![],
            active_interface: None,
            boot_time_at,
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            source: "tauri-native".to_string(),
        }
    }

    pub fn collect_sample() -> HardwareTelemetrySample {
        let cpu_usage_pct = sample_cpu_pct();
        let (ram_total_mb, ram_available_mb, ram_used_mb, ram_usage_pct) = sample_memory();
        let (display_count, primary_resolution, refresh_rate_hz) = sample_display();
        let (battery_present, battery_percent, is_charging, ac_connected, power_status, remaining_battery_min) =
            sample_power();
        let uptime = unsafe { GetTickCount64() / 1000 };

        let internet_up = probe_internet_connectivity();
        HardwareTelemetrySample {
            cpu_usage_pct,
            ram_total_mb,
            ram_available_mb,
            ram_used_mb,
            ram_usage_pct,
            system_uptime_seconds: Some(uptime),
            battery_present,
            battery_percent,
            battery_health_pct: None,
            is_charging,
            ac_connected,
            power_status,
            remaining_battery_min,
            display_count,
            primary_resolution,
            refresh_rate_hz,
            is_display_sleeping: current_display_sleeping(),
            is_screen_locked: current_screen_locked(),
            network_connected: internet_up,
            internet_reachable: internet_up,
            active_interface: None,
            connection_type: if internet_up { "online".to_string() } else { "offline".to_string() },
            clock_drift_ms: current_clock_drift_ms(),
            timezone_name: None,
            active_app_name: current_active_app(),
            status: if is_collecting() {
                "collecting".to_string()
            } else {
                "available".to_string()
            },
            source: "tauri-native".to_string(),
            collected_at: now_iso_utc(),
        }
    }
}

pub fn get_hardware_inventory() -> HardwareInventorySnapshot {
    #[cfg(target_os = "windows")]
    return win_hw::collect_inventory();

    #[cfg(not(target_os = "windows"))]
    HardwareInventorySnapshot {
        hostname: std::env::var("HOSTNAME").unwrap_or_else(|_| "Workstation".to_string()),
        manufacturer: None,
        model: None,
        windows_edition: None,
        windows_version: None,
        windows_build: None,
        architecture: std::env::consts::ARCH.to_string(),
        cpu_manufacturer: None,
        cpu_model: None,
        cpu_cores: None,
        logical_processors: std::thread::available_parallelism()
            .map(|n| n.get() as u32)
            .unwrap_or(1),
        ram_total_mb: None,
        display_count: 1,
        primary_resolution: None,
        refresh_rate_hz: None,
        battery_present: None,
        battery_health_pct: None,
        network_adapters: vec![],
        active_interface: None,
        boot_time_at: None,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        source: "tauri-native".to_string(),
    }
}

pub fn sample_hardware_telemetry() -> HardwareTelemetrySample {
    #[cfg(target_os = "windows")]
    return win_hw::collect_sample();

    #[cfg(not(target_os = "windows"))]
    HardwareTelemetrySample {
        cpu_usage_pct: None,
        ram_total_mb: None,
        ram_available_mb: None,
        ram_used_mb: None,
        ram_usage_pct: None,
        system_uptime_seconds: None,
        battery_present: None,
        battery_percent: None,
        battery_health_pct: None,
        is_charging: None,
        ac_connected: None,
        power_status: "UNKNOWN".to_string(),
        remaining_battery_min: None,
        display_count: 1,
        primary_resolution: None,
        refresh_rate_hz: None,
        is_display_sleeping: current_display_sleeping(),
        is_screen_locked: current_screen_locked(),
        network_connected: true,
        internet_reachable: true,
        active_interface: None,
        connection_type: "unknown".to_string(),
        clock_drift_ms: current_clock_drift_ms(),
        timezone_name: None,
        active_app_name: current_active_app(),
        status: "available".to_string(),
        source: "tauri-native".to_string(),
        collected_at: now_iso_utc(),
    }
}

pub fn get_monitoring_capabilities() -> Vec<MonitoringCapabilityReport> {
    let ts = now_iso_utc();
    let perm_lost = hook_permission_lost();
    let running = hooks_active();
    let input_status = if perm_lost {
        "permission_required"
    } else if running {
        "collecting"
    } else {
        "available"
    };

    #[cfg(target_os = "windows")]
    let (bat_present, _, _, _, _, _) = win_hw::sample_power();
    #[cfg(not(target_os = "windows"))]
    let bat_present: Option<bool> = None;

    vec![
        MonitoringCapabilityReport {
            capability: "keyboard".to_string(),
            status: input_status.to_string(),
            detail: "Win32 WH_KEYBOARD_LL aggregate count (no key values stored)".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "mouse".to_string(),
            status: input_status.to_string(),
            detail: "Win32 WH_MOUSE_LL clicks/moves/scroll count (no coordinates)".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "battery".to_string(),
            status: match bat_present {
                Some(true) => "available".to_string(),
                Some(false) => "unsupported".to_string(),
                None => "unavailable".to_string(),
            },
            detail: "Windows GetSystemPowerStatus interface".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "power_events".to_string(),
            status: if running { "available" } else { "unavailable" }.to_string(),
            detail: "WM_POWERBROADCAST suspend/resume/shutdown listeners".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "display_events".to_string(),
            status: "available".to_string(),
            detail: "GetSystemMetrics(SM_CMONITORS) + EnumDisplaySettingsW".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "system_performance".to_string(),
            status: "available".to_string(),
            detail: "GetSystemTimes + GlobalMemoryStatusEx + GetTickCount64".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "windows_session".to_string(),
            status: if running { "available" } else { "unavailable" }.to_string(),
            detail: "WTSRegisterSessionNotification + OpenInputDesktop lock detection".to_string(),
            checked_at: ts.clone(),
        },
        MonitoringCapabilityReport {
            capability: "network".to_string(),
            status: "available".to_string(),
            detail: "Backend reachability & queue synchronization diagnostics".to_string(),
            checked_at: ts,
        },
    ]
}

use crate::crypto_store::AppUsageEntry;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

static START_INSTANT: OnceLock<Instant> = OnceLock::new();
static APP_USAGE_MAP: OnceLock<Mutex<HashMap<String, (Option<String>, u32)>>> = OnceLock::new();
static LAST_ACTIVE_APP: OnceLock<Mutex<Option<String>>> = OnceLock::new();

static IS_COLLECTING: AtomicBool = AtomicBool::new(false);
static IS_ON_BREAK: AtomicBool = AtomicBool::new(false);
static PERMISSION_LOST: AtomicBool = AtomicBool::new(false);
static IS_SCREEN_LOCKED: AtomicBool = AtomicBool::new(false);
static IS_DISPLAY_SLEEPING: AtomicBool = AtomicBool::new(false);
static WAS_SYSTEM_SUSPENDED: AtomicBool = AtomicBool::new(false);

static SESSION_START_MONO_MS: AtomicU64 = AtomicU64::new(0);
static LAST_INPUT_MONO_MS: AtomicU64 = AtomicU64::new(0);
static LAST_KEYBOARD_AT_MS: AtomicU64 = AtomicU64::new(0);
static LAST_MOUSE_AT_MS: AtomicU64 = AtomicU64::new(0);
static LAST_WALL_MS: AtomicU64 = AtomicU64::new(0);
static LAST_DRIFT_CHECK_MONO_MS: AtomicU64 = AtomicU64::new(0);
static LAST_CLOCK_DRIFT_MS: AtomicI64 = AtomicI64::new(0);
static LAST_MONITOR_COUNT: AtomicU32 = AtomicU32::new(1);
static LAST_AC_LINE_STATUS: AtomicU32 = AtomicU32::new(255);
static LAST_INIT_ERROR: OnceLock<Mutex<Option<String>>> = OnceLock::new();
static LIFECYCLE_STATE: OnceLock<Mutex<String>> = OnceLock::new();

static KEYBOARD_COUNT: AtomicU32 = AtomicU32::new(0);
static MOUSE_CLICK_COUNT: AtomicU32 = AtomicU32::new(0);
static MOUSE_MOVE_COUNT: AtomicU32 = AtomicU32::new(0);
static MOUSE_SCROLL_COUNT: AtomicU32 = AtomicU32::new(0);

static SYSTEM_EVENTS: OnceLock<Mutex<Vec<SystemEventRecord>>> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemEventRecord {
    pub event_type: String,
    pub source: String,
    pub occurred_at_ms: u64,
}

pub fn push_system_event(event_type: &str, source: &str) {
    let list = SYSTEM_EVENTS.get_or_init(|| Mutex::new(Vec::new()));
    if let Ok(mut guard) = list.lock() {
        if guard.len() < 200 {
            guard.push(SystemEventRecord {
                event_type: event_type.to_string(),
                source: source.to_string(),
                occurred_at_ms: wall_ms(),
            });
        }
    }
}

pub fn drain_system_events() -> Vec<SystemEventRecord> {
    let list = SYSTEM_EVENTS.get_or_init(|| Mutex::new(Vec::new()));
    if let Ok(mut guard) = list.lock() {
        return std::mem::take(&mut *guard);
    }
    vec![]
}

pub fn current_display_sleeping() -> bool {
    IS_DISPLAY_SLEEPING.load(Ordering::Relaxed)
}

pub fn current_screen_locked() -> bool {
    IS_SCREEN_LOCKED.load(Ordering::Relaxed)
}

pub fn current_clock_drift_ms() -> i64 {
    LAST_CLOCK_DRIFT_MS.load(Ordering::Relaxed)
}

pub fn current_active_app() -> Option<String> {
    active_app_slot().lock().ok().and_then(|g| g.clone())
}

pub fn hook_permission_lost() -> bool {
    PERMISSION_LOST.load(Ordering::Relaxed)
}

pub fn current_lifecycle_state() -> String {
    LIFECYCLE_STATE
        .get_or_init(|| Mutex::new("STOPPED".to_string()))
        .lock()
        .map(|g| g.clone())
        .unwrap_or_else(|_| "UNKNOWN".to_string())
}

pub fn set_lifecycle_state(next: &str) {
    if let Ok(mut g) = LIFECYCLE_STATE.get_or_init(|| Mutex::new("STOPPED".to_string())).lock() {
        *g = next.to_string();
    }
}

pub fn current_last_error() -> Option<String> {
    LAST_INIT_ERROR.get_or_init(|| Mutex::new(None)).lock().ok().and_then(|g| g.clone())
}

fn set_last_error(msg: String) {
    if let Ok(mut g) = LAST_INIT_ERROR.get_or_init(|| Mutex::new(None)).lock() {
        *g = Some(msg);
    }
}

pub fn hooks_active() -> bool {
    #[cfg(target_os = "windows")]
    return HOOK_STARTED.load(Ordering::Relaxed);
    #[cfg(not(target_os = "windows"))]
    return IS_COLLECTING.load(Ordering::Relaxed);
}

pub fn is_collecting() -> bool {
    IS_COLLECTING.load(Ordering::Relaxed)
}

#[cfg(target_os = "windows")]
static HOOK_STARTED: AtomicBool = AtomicBool::new(false);

fn app_map() -> &'static Mutex<HashMap<String, (Option<String>, u32)>> {
    APP_USAGE_MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

fn active_app_slot() -> &'static Mutex<Option<String>> {
    LAST_ACTIVE_APP.get_or_init(|| Mutex::new(None))
}

fn monotonic_ms() -> u64 {
    let origin = START_INSTANT.get_or_init(Instant::now);
    origin.elapsed().as_millis() as u64
}

fn wall_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn check_and_record_clock_drift() -> i64 {
    let now_wall = wall_ms();
    let now_mono = monotonic_ms();
    let prev_wall = LAST_WALL_MS.swap(now_wall, Ordering::AcqRel);
    let prev_mono = LAST_DRIFT_CHECK_MONO_MS.swap(now_mono, Ordering::AcqRel);
    if prev_wall == 0 || prev_mono == 0 {
        return 0;
    }
    let wall_delta = (now_wall as i64) - (prev_wall as i64);
    let mono_delta = (now_mono as i64) - (prev_mono as i64);
    let drift = wall_delta - mono_delta;
    if drift.abs() > 5000 {
        LAST_CLOCK_DRIFT_MS.store(drift, Ordering::Relaxed);
    }
    drift
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemTelemetrySnapshot {
    pub battery_percent: Option<u8>,
    pub is_charging: Option<bool>,
    pub power_status: String,
    pub monitor_count: u32,
    pub system_uptime_seconds: Option<u64>,
    pub is_screen_locked: bool,
    pub is_display_sleeping: bool,
    pub is_system_suspended: bool,
    pub clock_drift_ms: i64,
    pub active_app_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivitySnapshot {
    pub keyboard_count: u32,
    pub mouse_click_count: u32,
    pub mouse_movement_count: u32,
    pub mouse_scroll_count: u32,
    pub last_keyboard_at_ms: u64,
    pub last_mouse_at_ms: u64,
    pub seconds_since_last_input: u64,
    pub monotonic_elapsed_ms: u64,
    pub is_collecting: bool,
    pub is_on_break: bool,
    pub permission_lost: bool,
    pub is_device_locked: bool,
    pub battery_percent: Option<u8>,
    pub is_charging: Option<bool>,
    pub power_status: String,
    pub monitor_count: u32,
    pub system_uptime_seconds: Option<u64>,
    pub is_display_sleeping: bool,
    pub is_system_suspended: bool,
    pub clock_drift_ms: i64,
    pub active_app_name: Option<String>,
    pub app_usages: Vec<AppUsageEntry>,
}

#[cfg(target_os = "windows")]
mod win_hooks {
    use super::*;
    use std::path::Path;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::Power::{
        GetSystemPowerStatus, RegisterPowerSettingNotification, SYSTEM_POWER_STATUS,
    };
    use windows_sys::Win32::System::RemoteDesktop::{
        WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
    };
    use windows_sys::Win32::System::StationsAndDesktops::{CloseDesktop, OpenInputDesktop};
    use windows_sys::Win32::System::SystemInformation::{GetTickCount, GetTickCount64};
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, CreateWindowExW, DefWindowProcW, DispatchMessageW, GetForegroundWindow,
        GetMessageW, GetSystemMetrics, GetWindowTextW, GetWindowThreadProcessId, RegisterClassW,
        SetWindowsHookExW, TranslateMessage, HHOOK, MSG, PBT_APMPOWERSTATUSCHANGE,
        PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, PBT_APMSUSPEND, SM_CMONITORS, WH_KEYBOARD_LL,
        WH_MOUSE_LL, WM_DISPLAYCHANGE, WM_ENDSESSION, WM_KEYDOWN, WM_LBUTTONDOWN, WM_MBUTTONDOWN,
        WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_POWERBROADCAST, WM_QUERYENDSESSION, WM_RBUTTONDOWN,
        WM_SYSKEYDOWN, WM_WTSSESSION_CHANGE, WNDCLASSW,
    };

    const WTS_SESSION_LOCK: u32 = 0x7;
    const WTS_SESSION_UNLOCK: u32 = 0x8;
    const WM_TIMECHANGE: u32 = 0x001E;
    const PBT_POWERSETTINGCHANGE: u32 = 0x8013;
    const WM_MOUSEHWHEEL_MSG: u32 = 0x020E;
    const WM_XBUTTONDOWN_MSG: u32 = 0x020B;
    const GUID_CONSOLE_DISPLAY_STATE: GUID = GUID {
        data1: 0x6fe69556,
        data2: 0x704a,
        data3: 0x47a0,
        data4: [0x8f, 0x24, 0xc2, 0x8d, 0x93, 0x6f, 0xda, 0x47],
    };

    unsafe extern "system" fn ll_keyboard_proc(
        code: i32,
        w_param: WPARAM,
        l_param: LPARAM,
    ) -> LRESULT {
        let wp = w_param as u32;
        if code >= 0
            && IS_COLLECTING.load(Ordering::Relaxed)
            && !IS_ON_BREAK.load(Ordering::Relaxed)
            && !IS_SCREEN_LOCKED.load(Ordering::Relaxed)
            && !IS_DISPLAY_SLEEPING.load(Ordering::Relaxed)
            && (wp == WM_KEYDOWN || wp == WM_SYSKEYDOWN)
        {
            // Privacy invariant: increment aggregate counter only; never read KBDLLHOOKSTRUCT.vkCode
            KEYBOARD_COUNT.fetch_add(1, Ordering::Relaxed);
            LAST_INPUT_MONO_MS.store(monotonic_ms(), Ordering::Relaxed);
            LAST_KEYBOARD_AT_MS.store(wall_ms(), Ordering::Relaxed);
        }
        CallNextHookEx(0 as HHOOK, code, w_param, l_param)
    }

    unsafe extern "system" fn ll_mouse_proc(
        code: i32,
        w_param: WPARAM,
        l_param: LPARAM,
    ) -> LRESULT {
        if code >= 0
            && IS_COLLECTING.load(Ordering::Relaxed)
            && !IS_ON_BREAK.load(Ordering::Relaxed)
            && !IS_SCREEN_LOCKED.load(Ordering::Relaxed)
            && !IS_DISPLAY_SLEEPING.load(Ordering::Relaxed)
        {
            let msg = w_param as u32;
            // Privacy invariant: increment aggregate counters only; never read MSLLHOOKSTRUCT.pt
            if msg == WM_LBUTTONDOWN || msg == WM_RBUTTONDOWN || msg == WM_MBUTTONDOWN || msg == WM_XBUTTONDOWN_MSG {
                MOUSE_CLICK_COUNT.fetch_add(1, Ordering::Relaxed);
                LAST_INPUT_MONO_MS.store(monotonic_ms(), Ordering::Relaxed);
                LAST_MOUSE_AT_MS.store(wall_ms(), Ordering::Relaxed);
            } else if msg == WM_MOUSEWHEEL || msg == WM_MOUSEHWHEEL_MSG {
                MOUSE_SCROLL_COUNT.fetch_add(1, Ordering::Relaxed);
                LAST_INPUT_MONO_MS.store(monotonic_ms(), Ordering::Relaxed);
                LAST_MOUSE_AT_MS.store(wall_ms(), Ordering::Relaxed);
            } else if msg == WM_MOUSEMOVE {
                MOUSE_MOVE_COUNT.fetch_add(1, Ordering::Relaxed);
                LAST_INPUT_MONO_MS.store(monotonic_ms(), Ordering::Relaxed);
                LAST_MOUSE_AT_MS.store(wall_ms(), Ordering::Relaxed);
            }
        }
        CallNextHookEx(0 as HHOOK, code, w_param, l_param)
    }

    unsafe extern "system" fn telemetry_wnd_proc(
        hwnd: HWND,
        msg: u32,
        w_param: WPARAM,
        l_param: LPARAM,
    ) -> LRESULT {
        match msg {
            WM_WTSSESSION_CHANGE => {
                if w_param as u32 == WTS_SESSION_LOCK {
                    IS_SCREEN_LOCKED.store(true, Ordering::SeqCst);
                    push_system_event("SCREEN_LOCK", "windows_wts");
                } else if w_param as u32 == WTS_SESSION_UNLOCK {
                    IS_SCREEN_LOCKED.store(false, Ordering::SeqCst);
                    push_system_event("SCREEN_UNLOCK", "windows_wts");
                }
            }
            WM_POWERBROADCAST => {
                let event = w_param as u32;
                if event == PBT_APMSUSPEND {
                    WAS_SYSTEM_SUSPENDED.store(true, Ordering::SeqCst);
                    IS_DISPLAY_SLEEPING.store(true, Ordering::SeqCst);
                    push_system_event("SYSTEM_SUSPEND", "windows_power");
                } else if event == PBT_APMRESUMEAUTOMATIC || event == PBT_APMRESUMESUSPEND {
                    IS_DISPLAY_SLEEPING.store(false, Ordering::SeqCst);
                    push_system_event("SYSTEM_RESUME", "windows_power");
                } else if event == PBT_APMPOWERSTATUSCHANGE {
                    let mut sps: SYSTEM_POWER_STATUS = std::mem::zeroed();
                    if GetSystemPowerStatus(&mut sps) != 0 {
                        let prev = LAST_AC_LINE_STATUS.swap(sps.ACLineStatus as u32, Ordering::SeqCst);
                        if prev != 255 && prev != sps.ACLineStatus as u32 {
                            if sps.ACLineStatus == 1 {
                                push_system_event("POWER_AC_CONNECTED", "windows_power");
                            } else if sps.ACLineStatus == 0 {
                                push_system_event("POWER_BATTERY_DISCHARGING", "windows_power");
                            }
                        }
                    }
                } else if event == PBT_POWERSETTINGCHANGE && l_param != 0 {
                    // POWERBROADCAST_SETTING data integer starts at byte offset 20
                    let val = *(l_param as *const u8).add(20) as i32;
                    if val == 0 {
                        IS_DISPLAY_SLEEPING.store(true, Ordering::SeqCst);
                        push_system_event("DISPLAY_SLEEP", "windows_power_setting");
                    } else if val == 1 {
                        IS_DISPLAY_SLEEPING.store(false, Ordering::SeqCst);
                        push_system_event("DISPLAY_WAKE", "windows_power_setting");
                    } else if val == 2 {
                        push_system_event("DISPLAY_DIMMED", "windows_power_setting");
                    }
                }
            }
            WM_DISPLAYCHANGE => {
                let now_monitors = GetSystemMetrics(SM_CMONITORS).max(1) as u32;
                let prev = LAST_MONITOR_COUNT.swap(now_monitors, Ordering::SeqCst);
                if now_monitors > prev {
                    push_system_event("DISPLAY_CONNECTED", "windows_display");
                } else if now_monitors < prev {
                    push_system_event("DISPLAY_DISCONNECTED", "windows_display");
                } else {
                    push_system_event("DISPLAY_CONFIG_CHANGED", "windows_display");
                }
            }
            WM_TIMECHANGE => {
                push_system_event("CLOCK_ANOMALY", "windows_timechange");
            }
            WM_QUERYENDSESSION | WM_ENDSESSION => {
                WAS_SYSTEM_SUSPENDED.store(true, Ordering::SeqCst);
                push_system_event("SYSTEM_SHUTDOWN_PENDING", "windows_power");
            }
            _ => {}
        }
        DefWindowProcW(hwnd, msg, w_param, l_param)
    }

    pub fn sample_power_status() -> (Option<u8>, Option<bool>, String) {
        unsafe {
            let mut sps: SYSTEM_POWER_STATUS = std::mem::zeroed();
            if GetSystemPowerStatus(&mut sps) == 0 {
                return (None, None, "UNKNOWN".to_string());
            }
            let has_battery = (sps.BatteryFlag & 128) == 0 && sps.BatteryLifePercent <= 100;
            let percent = if has_battery {
                Some(sps.BatteryLifePercent)
            } else {
                None
            };
            let is_charging = if has_battery {
                Some(sps.ACLineStatus == 1 || (sps.BatteryFlag & 8) != 0)
            } else {
                None
            };
            let status = if !has_battery {
                "AC_DESKTOP".to_string()
            } else if is_charging == Some(true) {
                "CHARGING".to_string()
            } else if sps.BatteryLifePercent <= 5 || (sps.BatteryFlag & 4) != 0 {
                "CRITICAL_BATTERY".to_string()
            } else if sps.BatteryLifePercent <= 15 || (sps.BatteryFlag & 2) != 0 {
                "LOW_BATTERY".to_string()
            } else {
                "DISCHARGING".to_string()
            };
            (percent, is_charging, status)
        }
    }

    pub fn sample_monitor_count() -> u32 {
        unsafe { GetSystemMetrics(SM_CMONITORS).max(1) as u32 }
    }

    pub fn sample_uptime_seconds() -> u64 {
        unsafe { GetTickCount64() / 1000 }
    }

    pub fn check_screen_locked() -> bool {
        if IS_SCREEN_LOCKED.load(Ordering::Relaxed) {
            return true;
        }
        unsafe {
            let desktop = OpenInputDesktop(0, 0, 0x0001);
            if desktop.is_null() {
                true
            } else {
                CloseDesktop(desktop);
                false
            }
        }
    }

    pub fn sample_foreground_app() -> Option<(String, Option<String>)> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() {
                return None;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return None;
            }

            let mut title_buf = [0u16; 128];
            let title_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
            let title = if title_len > 0 {
                let s = String::from_utf16_lossy(&title_buf[..title_len as usize]);
                Some(s.chars().take(120).collect::<String>())
            } else {
                None
            };

            let proc_handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            let app_name = if !proc_handle.is_null() {
                let mut path_buf = [0u16; 260];
                let mut len = path_buf.len() as u32;
                let ok = QueryFullProcessImageNameW(proc_handle, 0, path_buf.as_mut_ptr(), &mut len);
                CloseHandle(proc_handle);
                if ok != 0 && len > 0 {
                    let full = String::from_utf16_lossy(&path_buf[..len as usize]);
                    Path::new(&full)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("unknown.exe")
                        .to_string()
                } else {
                    "desktop-app".to_string()
                }
            } else {
                "desktop-app".to_string()
            };

            Some((app_name, title))
        }
    }

    pub fn ensure_hooks_running() {
        if HOOK_STARTED
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        // Thread 1: Win32 message pump for LL keyboard/mouse hooks & WTS lock/power events
        std::thread::spawn(|| unsafe {
            set_lifecycle_state("INITIALIZING");
            LAST_MONITOR_COUNT.store(GetSystemMetrics(SM_CMONITORS).max(1) as u32, Ordering::SeqCst);
            let kb_hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(ll_keyboard_proc), 0 as _, 0);
            let ms_hook = SetWindowsHookExW(WH_MOUSE_LL, Some(ll_mouse_proc), 0 as _, 0);
            if kb_hook.is_null() || ms_hook.is_null() {
                PERMISSION_LOST.store(true, Ordering::Relaxed);
                set_last_error("Win32 low-level keyboard or mouse hook registration denied".to_string());
                set_lifecycle_state("ERROR");
            } else {
                set_lifecycle_state(if IS_COLLECTING.load(Ordering::Relaxed) { "RUNNING" } else { "STOPPED" });
            }

            let class_name: Vec<u16> = "TekzowTelemetryWnd\0".encode_utf16().collect();
            let wc = WNDCLASSW {
                style: 0,
                lpfnWndProc: Some(telemetry_wnd_proc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: 0 as _,
                hIcon: 0 as _,
                hCursor: 0 as _,
                hbrBackground: 0 as _,
                lpszMenuName: std::ptr::null(),
                lpszClassName: class_name.as_ptr(),
            };
            RegisterClassW(&wc);
            // Use top-level hidden window (0 as HWND, NOT HWND_MESSAGE) so WM_POWERBROADCAST & WM_DISPLAYCHANGE deliver
            let hwnd = CreateWindowExW(
                0,
                class_name.as_ptr(),
                class_name.as_ptr(),
                0,
                0,
                0,
                0,
                0,
                0 as _,
                0 as _,
                0 as _,
                std::ptr::null(),
            );
            if !hwnd.is_null() {
                WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);
                RegisterPowerSettingNotification(hwnd, &GUID_CONSOLE_DISPLAY_STATE, 0);
            }

            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, 0 as _, 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });

        // Thread 2: 1-second foreground application sampler & clock drift monitor
        std::thread::spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            check_and_record_clock_drift();
            if IS_COLLECTING.load(Ordering::Relaxed)
                && !IS_ON_BREAK.load(Ordering::Relaxed)
                && !check_screen_locked()
                && !IS_DISPLAY_SLEEPING.load(Ordering::Relaxed)
            {
                if let Some((app_name, title)) = sample_foreground_app() {
                    if let Ok(mut slot) = active_app_slot().lock() {
                        *slot = Some(app_name.clone());
                    }
                    if let Ok(mut map) = app_map().lock() {
                        let entry = map.entry(app_name).or_insert((title.clone(), 0));
                        if title.is_some() {
                            entry.0 = title;
                        }
                        entry.1 = entry.1.saturating_add(1);
                    }
                }
            }
        });
    }

    pub fn os_idle_seconds() -> Option<u64> {
        unsafe {
            let mut info = LASTINPUTINFO {
                cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut info) != 0 {
                let now_ticks = GetTickCount();
                let diff_ms = now_ticks.wrapping_sub(info.dwTime);
                Some((diff_ms / 1000) as u64)
            } else {
                None
            }
        }
    }
}

pub fn get_system_telemetry() -> SystemTelemetrySnapshot {
    check_and_record_clock_drift();
    #[cfg(target_os = "windows")]
    let (battery_percent, is_charging, power_status, monitor_count, system_uptime_seconds, locked) = {
        let (bp, chg, ps) = win_hooks::sample_power_status();
        (
            bp,
            chg,
            ps,
            win_hooks::sample_monitor_count(),
            Some(win_hooks::sample_uptime_seconds()),
            win_hooks::check_screen_locked(),
        )
    };
    #[cfg(not(target_os = "windows"))]
    let (battery_percent, is_charging, power_status, monitor_count, system_uptime_seconds, locked) = (
        None,
        None,
        "AC".to_string(),
        1u32,
        None,
        IS_SCREEN_LOCKED.load(Ordering::Relaxed),
    );

    let active_app_name = active_app_slot().lock().ok().and_then(|g| g.clone());

    SystemTelemetrySnapshot {
        battery_percent,
        is_charging,
        power_status,
        monitor_count,
        system_uptime_seconds,
        is_screen_locked: locked,
        is_display_sleeping: IS_DISPLAY_SLEEPING.load(Ordering::Relaxed),
        is_system_suspended: WAS_SYSTEM_SUSPENDED.load(Ordering::Relaxed),
        clock_drift_ms: LAST_CLOCK_DRIFT_MS.load(Ordering::Relaxed),
        active_app_name,
    }
}

pub fn start_collection() {
    // Idempotent: if already collecting during navigation or remount, preserve current minute bucket counters
    if IS_COLLECTING.load(Ordering::Relaxed) {
        set_lifecycle_state(if IS_ON_BREAK.load(Ordering::Relaxed) { "PAUSED" } else { "RUNNING" });
        return;
    }
    let now = monotonic_ms();
    KEYBOARD_COUNT.store(0, Ordering::Relaxed);
    MOUSE_CLICK_COUNT.store(0, Ordering::Relaxed);
    MOUSE_MOVE_COUNT.store(0, Ordering::Relaxed);
    MOUSE_SCROLL_COUNT.store(0, Ordering::Relaxed);
    LAST_CLOCK_DRIFT_MS.store(0, Ordering::Relaxed);
    WAS_SYSTEM_SUSPENDED.store(false, Ordering::Relaxed);
    push_system_event("MONITORING_STARTED", "tekzow_service");
    if let Ok(mut map) = app_map().lock() {
        map.clear();
    }
    SESSION_START_MONO_MS.store(now, Ordering::Relaxed);
    LAST_INPUT_MONO_MS.store(now, Ordering::Relaxed);
    LAST_WALL_MS.store(wall_ms(), Ordering::Relaxed);
    LAST_DRIFT_CHECK_MONO_MS.store(now, Ordering::Relaxed);
    IS_ON_BREAK.store(false, Ordering::Relaxed);
    PERMISSION_LOST.store(false, Ordering::Relaxed);
    IS_COLLECTING.store(true, Ordering::SeqCst);
    set_lifecycle_state("RUNNING");

    #[cfg(target_os = "windows")]
    win_hooks::ensure_hooks_running();
}

pub fn stop_collection() {
    IS_COLLECTING.store(false, Ordering::SeqCst);
    IS_ON_BREAK.store(false, Ordering::SeqCst);
    set_lifecycle_state("STOPPED");
    KEYBOARD_COUNT.store(0, Ordering::Relaxed);
    MOUSE_CLICK_COUNT.store(0, Ordering::Relaxed);
    MOUSE_MOVE_COUNT.store(0, Ordering::Relaxed);
    MOUSE_SCROLL_COUNT.store(0, Ordering::Relaxed);
    push_system_event("MONITORING_STOPPED", "tekzow_service");
    if let Ok(mut map) = app_map().lock() {
        map.clear();
    }
}

pub fn set_break_state(on_break: bool) {
    IS_ON_BREAK.store(on_break, Ordering::SeqCst);
    if IS_COLLECTING.load(Ordering::Relaxed) {
        set_lifecycle_state(if on_break { "PAUSED" } else { "RUNNING" });
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveActivityPeek {
    pub raw_input_active: bool,
    pub is_collecting: bool,
    pub is_on_break: bool,
    pub permission_lost: bool,
    pub is_screen_locked: bool,
    pub is_display_sleeping: bool,
    pub keyboard_count: u32,
    pub mouse_click_count: u32,
    pub mouse_movement_count: u32,
    pub mouse_scroll_count: u32,
    pub seconds_since_last_input: u64,
    pub active_app_name: Option<String>,
}

pub fn peek_live_activity() -> LiveActivityPeek {
    let now = monotonic_ms();
    let collecting = IS_COLLECTING.load(Ordering::Relaxed);
    let on_break = IS_ON_BREAK.load(Ordering::Relaxed);
    let last_hook_ms = LAST_INPUT_MONO_MS.load(Ordering::Relaxed);
    let hook_idle_sec = if now >= last_hook_ms {
        (now - last_hook_ms) / 1000
    } else {
        0
    };

    #[cfg(target_os = "windows")]
    let seconds_since_last_input = match win_hooks::os_idle_seconds() {
        Some(os_idle) => os_idle.min(hook_idle_sec),
        None => {
            PERMISSION_LOST.store(true, Ordering::Relaxed);
            hook_idle_sec
        }
    };

    #[cfg(not(target_os = "windows"))]
    let seconds_since_last_input = hook_idle_sec;

    LiveActivityPeek {
        raw_input_active: true,
        is_collecting: collecting,
        is_on_break: on_break,
        permission_lost: PERMISSION_LOST.load(Ordering::Relaxed),
        is_screen_locked: current_screen_locked(),
        is_display_sleeping: current_display_sleeping(),
        keyboard_count: KEYBOARD_COUNT.load(Ordering::Relaxed),
        mouse_click_count: MOUSE_CLICK_COUNT.load(Ordering::Relaxed),
        mouse_movement_count: MOUSE_MOVE_COUNT.load(Ordering::Relaxed),
        mouse_scroll_count: MOUSE_SCROLL_COUNT.load(Ordering::Relaxed),
        seconds_since_last_input,
        active_app_name: current_active_app(),
    }
}

pub fn take_snapshot_and_reset_bucket() -> ActivitySnapshot {
    let now = monotonic_ms();
    let collecting = IS_COLLECTING.load(Ordering::Relaxed);
    let on_break = IS_ON_BREAK.load(Ordering::Relaxed);

    let kb = KEYBOARD_COUNT.swap(0, Ordering::AcqRel);
    let clicks = MOUSE_CLICK_COUNT.swap(0, Ordering::AcqRel);
    let moves = MOUSE_MOVE_COUNT.swap(0, Ordering::AcqRel);
    let scrolls = MOUSE_SCROLL_COUNT.swap(0, Ordering::AcqRel);
    let suspended = WAS_SYSTEM_SUSPENDED.swap(false, Ordering::AcqRel);
    let drift = LAST_CLOCK_DRIFT_MS.swap(0, Ordering::AcqRel);
    if drift.abs() > 15000 {
        push_system_event("CLOCK_ANOMALY", "tekzow_clock");
    }

    let mut usages = Vec::new();
    if let Ok(mut map) = app_map().lock() {
        for (app_name, (window_title, seconds)) in map.drain() {
            if seconds > 0 {
                usages.push(AppUsageEntry {
                    app_name,
                    window_title,
                    seconds,
                });
            }
        }
    }

    let start_ms = SESSION_START_MONO_MS.load(Ordering::Relaxed);
    let elapsed_ms = if collecting && now >= start_ms {
        now - start_ms
    } else {
        0
    };

    let last_hook_ms = LAST_INPUT_MONO_MS.load(Ordering::Relaxed);
    let hook_idle_sec = if now >= last_hook_ms {
        (now - last_hook_ms) / 1000
    } else {
        0
    };

    #[cfg(target_os = "windows")]
    let seconds_since_last_input = match win_hooks::os_idle_seconds() {
        Some(os_idle) => os_idle.min(hook_idle_sec),
        None => {
            PERMISSION_LOST.store(true, Ordering::Relaxed);
            hook_idle_sec
        }
    };

    #[cfg(not(target_os = "windows"))]
    let seconds_since_last_input = hook_idle_sec;

    let sys = get_system_telemetry();

    ActivitySnapshot {
        keyboard_count: kb,
        mouse_click_count: clicks,
        mouse_movement_count: moves,
        mouse_scroll_count: scrolls,
        last_keyboard_at_ms: LAST_KEYBOARD_AT_MS.load(Ordering::Relaxed),
        last_mouse_at_ms: LAST_MOUSE_AT_MS.load(Ordering::Relaxed),
        seconds_since_last_input,
        monotonic_elapsed_ms: elapsed_ms,
        is_collecting: collecting,
        is_on_break: on_break,
        permission_lost: PERMISSION_LOST.load(Ordering::Relaxed),
        is_device_locked: sys.is_screen_locked,
        battery_percent: sys.battery_percent,
        is_charging: sys.is_charging,
        power_status: sys.power_status,
        monitor_count: sys.monitor_count,
        system_uptime_seconds: sys.system_uptime_seconds,
        is_display_sleeping: sys.is_display_sleeping,
        is_system_suspended: suspended,
        clock_drift_ms: drift,
        active_app_name: sys.active_app_name,
        app_usages: usages,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collector_resets_counters_per_bucket_and_blocks_when_stopped() {
        start_collection();
        KEYBOARD_COUNT.fetch_add(15, Ordering::Relaxed);
        MOUSE_CLICK_COUNT.fetch_add(4, Ordering::Relaxed);
        MOUSE_MOVE_COUNT.fetch_add(42, Ordering::Relaxed);

        let snap1 = take_snapshot_and_reset_bucket();
        assert!(snap1.is_collecting);
        assert_eq!(snap1.keyboard_count, 15);
        assert_eq!(snap1.mouse_click_count, 4);
        assert_eq!(snap1.mouse_movement_count, 42);

        let snap2 = take_snapshot_and_reset_bucket();
        assert_eq!(snap2.keyboard_count, 0);
        assert_eq!(snap2.mouse_click_count, 0);
        assert_eq!(snap2.mouse_movement_count, 0);

        set_break_state(true);
        assert!(take_snapshot_and_reset_bucket().is_on_break);

        stop_collection();
        assert!(!take_snapshot_and_reset_bucket().is_collecting);
    }
}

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

static IDLE_THRESHOLD_SECONDS: AtomicU64 = AtomicU64::new(300);
static STATE_ENGINE: OnceLock<Mutex<TrackingStateEngine>> = OnceLock::new();
static ENGINE_THREAD_STARTED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TrackingMachineState {
    Active,
    Idle,
    Break,
    ClockedOut,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum VerificationStatus {
    Verified,
    Unverified,
    Suspended,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackingIntervalRecord {
    pub start_at: String,
    pub end_at: Option<String>,
    pub start_at_ms: u64,
    pub end_at_ms: Option<u64>,
    pub state: TrackingMachineState,
    pub verification_status: VerificationStatus,
    pub duration_seconds: u64,
}

struct OpenInterval {
    start_at_ms: u64,
    state: TrackingMachineState,
    verification_status: VerificationStatus,
}

struct TrackingStateEngine {
    current_state: TrackingMachineState,
    verification_status: VerificationStatus,
    open_interval: Option<OpenInterval>,
    closed_intervals: Vec<TrackingIntervalRecord>,
    last_tick_mono_ms: u64,
    last_tick_wall_ms: u64,
    last_input_wall_ms: u64,
    last_idle_ms: u64,
    bucket_active_ms: u64,
    bucket_idle_ms: u64,
    bucket_unclassified_ms: u64,
    session_active_ms: u64,
    session_idle_ms: u64,
    session_unclassified_ms: u64,
}

impl Default for TrackingStateEngine {
    fn default() -> Self {
        Self {
            current_state: TrackingMachineState::ClockedOut,
            verification_status: VerificationStatus::Verified,
            open_interval: None,
            closed_intervals: Vec::new(),
            last_tick_mono_ms: 0,
            last_tick_wall_ms: 0,
            last_input_wall_ms: 0,
            last_idle_ms: 0,
            bucket_active_ms: 0,
            bucket_idle_ms: 0,
            bucket_unclassified_ms: 0,
            session_active_ms: 0,
            session_idle_ms: 0,
            session_unclassified_ms: 0,
        }
    }
}

fn format_iso_utc(ms: u64) -> String {
    let secs = (ms / 1000) as i64;
    let millis = (ms % 1000) as u32;
    // Civil date conversion (Howard Hinnant algorithm) — zero external deps
    let z = secs.div_euclid(86400) + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = (z - era * 146097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    let sod = secs.rem_euclid(86400) as u64;
    let hour = sod / 3600;
    let min = (sod % 3600) / 60;
    let sec = sod % 60;
    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{min:02}:{sec:02}.{millis:03}Z")
}

fn state_engine() -> &'static Mutex<TrackingStateEngine> {
    STATE_ENGINE.get_or_init(|| Mutex::new(TrackingStateEngine::default()))
}

pub fn set_idle_threshold_seconds(secs: u64) {
    let clamped = secs.clamp(5, 3600);
    IDLE_THRESHOLD_SECONDS.store(clamped, Ordering::SeqCst);
}

pub fn get_idle_threshold_seconds() -> u64 {
    IDLE_THRESHOLD_SECONDS.load(Ordering::Relaxed)
}

impl TrackingStateEngine {
    fn start(&mut self, now_mono_ms: u64, now_wall_ms: u64) {
        self.current_state = TrackingMachineState::Active;
        self.verification_status = VerificationStatus::Verified;
        self.open_interval = Some(OpenInterval {
            start_at_ms: now_wall_ms,
            state: TrackingMachineState::Active,
            verification_status: VerificationStatus::Verified,
        });
        self.closed_intervals.clear();
        self.last_tick_mono_ms = now_mono_ms;
        self.last_tick_wall_ms = now_wall_ms;
        self.last_input_wall_ms = now_wall_ms;
        self.last_idle_ms = 0;
        self.bucket_active_ms = 0;
        self.bucket_idle_ms = 0;
        self.bucket_unclassified_ms = 0;
        self.session_active_ms = 0;
        self.session_idle_ms = 0;
        self.session_unclassified_ms = 0;
    }

    fn stop(&mut self, now_wall_ms: u64) {
        self.close_open_interval(now_wall_ms);
        self.current_state = TrackingMachineState::ClockedOut;
        self.verification_status = VerificationStatus::Verified;
        self.last_tick_mono_ms = 0;
        self.last_tick_wall_ms = 0;
    }

    fn close_open_interval(&mut self, end_wall_ms: u64) {
        if let Some(open) = self.open_interval.take() {
            let safe_end = end_wall_ms.max(open.start_at_ms);
            let dur_sec = (safe_end - open.start_at_ms) / 1000;
            if self.closed_intervals.len() < 500 {
                self.closed_intervals.push(TrackingIntervalRecord {
                    start_at: format_iso_utc(open.start_at_ms),
                    end_at: Some(format_iso_utc(safe_end)),
                    start_at_ms: open.start_at_ms,
                    end_at_ms: Some(safe_end),
                    state: open.state,
                    verification_status: open.verification_status,
                    duration_seconds: dur_sec,
                });
            }
        }
    }

    fn open_interval_snapshot(&self, now_wall_ms: u64) -> Option<TrackingIntervalRecord> {
        self.open_interval.as_ref().map(|open| {
            let safe_end = now_wall_ms.max(open.start_at_ms);
            TrackingIntervalRecord {
                start_at: format_iso_utc(open.start_at_ms),
                end_at: None,
                start_at_ms: open.start_at_ms,
                end_at_ms: None,
                state: open.state,
                verification_status: open.verification_status,
                duration_seconds: (safe_end - open.start_at_ms) / 1000,
            }
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn advance(
        &mut self,
        now_mono_ms: u64,
        now_wall_ms: u64,
        idle_ms: u64,
        threshold_seconds: u64,
        collecting: bool,
        on_break: bool,
        is_locked: bool,
        is_display_sleeping: bool,
        is_suspended_flag: bool,
        permission_lost: bool,
    ) {
        if !collecting {
            if self.current_state != TrackingMachineState::ClockedOut {
                self.stop(now_wall_ms);
            }
            return;
        }

        if self.last_tick_mono_ms == 0 {
            self.start(now_mono_ms, now_wall_ms);
            return;
        }

        let delta_mono = now_mono_ms.saturating_sub(self.last_tick_mono_ms);
        let delta_wall = now_wall_ms.saturating_sub(self.last_tick_wall_ms);
        self.last_tick_mono_ms = now_mono_ms;
        self.last_tick_wall_ms = now_wall_ms;

        // Laptop sleep/resume detection: monotonic or wall gap > 15s is NEVER counted as idle or active
        let slept = is_suspended_flag || delta_wall > delta_mono.saturating_add(15_000) || delta_mono > 15_000;
        let threshold_ms = threshold_seconds.max(1) * 1000;

        self.last_idle_ms = idle_ms;
        // Anchor last_input_wall_ms directly to the authoritative OS input timestamp
        self.last_input_wall_ms = now_wall_ms.saturating_sub(idle_ms);

        let (next_state, next_verification) = if on_break {
            (TrackingMachineState::Break, VerificationStatus::Verified)
        } else if slept {
            (self.current_state, VerificationStatus::Suspended)
        } else if is_locked || is_display_sleeping || permission_lost {
            (self.current_state, VerificationStatus::Unverified)
        } else if idle_ms >= threshold_ms {
            (TrackingMachineState::Idle, VerificationStatus::Verified)
        } else {
            (TrackingMachineState::Active, VerificationStatus::Verified)
        };

        // Transition intervals cleanly WITHOUT restarting an existing IDLE interval
        if next_state != self.current_state || next_verification != self.verification_status {
            if next_state == TrackingMachineState::Idle
                && self.current_state == TrackingMachineState::Active
                && next_verification == VerificationStatus::Verified
            {
                // Preserve the exact moment the idle threshold was crossed so no initial idle time is lost
                let overshoot_ms = idle_ms.saturating_sub(threshold_ms);
                let transition_at = now_wall_ms.saturating_sub(overshoot_ms);
                self.close_open_interval(transition_at);
                self.open_interval = Some(OpenInterval {
                    start_at_ms: transition_at,
                    state: TrackingMachineState::Idle,
                    verification_status: VerificationStatus::Verified,
                });
            } else {
                self.close_open_interval(now_wall_ms);
                self.open_interval = Some(OpenInterval {
                    start_at_ms: now_wall_ms,
                    state: next_state,
                    verification_status: next_verification,
                });
            }
            self.current_state = next_state;
            self.verification_status = next_verification;
        }

        // Accumulate elapsed monotonic time into buckets (sleep/break never count as active/idle)
        if slept || on_break {
            return;
        }
        if delta_mono == 0 {
            return;
        }
        if next_verification == VerificationStatus::Unverified {
            self.bucket_unclassified_ms = self.bucket_unclassified_ms.saturating_add(delta_mono);
            self.session_unclassified_ms = self.session_unclassified_ms.saturating_add(delta_mono);
        } else if next_state == TrackingMachineState::Idle {
            self.bucket_idle_ms = self.bucket_idle_ms.saturating_add(delta_mono);
            self.session_idle_ms = self.session_idle_ms.saturating_add(delta_mono);
        } else {
            self.bucket_active_ms = self.bucket_active_ms.saturating_add(delta_mono);
            self.session_active_ms = self.session_active_ms.saturating_add(delta_mono);
        }
    }

    fn drain_bucket(&mut self, now_wall_ms: u64) -> (u32, u32, u32, Vec<TrackingIntervalRecord>) {
        let act_sec = (self.bucket_active_ms / 1000) as u32;
        let idl_sec = (self.bucket_idle_ms / 1000) as u32;
        let unc_sec = (self.bucket_unclassified_ms / 1000) as u32;
        // Keep sub-second remainder so continuous polling never loses milliseconds
        self.bucket_active_ms %= 1000;
        self.bucket_idle_ms %= 1000;
        self.bucket_unclassified_ms %= 1000;

        let mut intervals = std::mem::take(&mut self.closed_intervals);
        if let Some(open) = self.open_interval_snapshot(now_wall_ms) {
            intervals.push(open);
        }
        (act_sec, idl_sec, unc_sec, intervals)
    }
}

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
    pub last_input_at_ms: u64,
    pub seconds_since_last_input: u64,
    pub monotonic_elapsed_ms: u64,
    pub active_seconds: u32,
    pub idle_seconds: u32,
    pub unclassified_seconds: u32,
    pub session_active_seconds: u64,
    pub session_idle_seconds: u64,
    pub session_unclassified_seconds: u64,
    pub idle_threshold_seconds: u64,
    pub current_state: TrackingMachineState,
    pub verification_status: VerificationStatus,
    pub open_interval: Option<TrackingIntervalRecord>,
    pub intervals: Vec<TrackingIntervalRecord>,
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

    pub fn os_idle_ms() -> Option<u64> {
        unsafe {
            let mut info = LASTINPUTINFO {
                cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut info) != 0 {
                let now_ticks = GetTickCount();
                let diff_ms = now_ticks.wrapping_sub(info.dwTime);
                Some(diff_ms as u64)
            } else {
                None
            }
        }
    }

    pub fn os_idle_seconds() -> Option<u64> {
        os_idle_ms().map(|ms| ms / 1000)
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

fn read_authoritative_idle_ms() -> u64 {
    #[cfg(target_os = "windows")]
    {
        if let Some(os_ms) = win_hooks::os_idle_ms() {
            PERMISSION_LOST.store(false, Ordering::Relaxed);
            return os_ms;
        }
        PERMISSION_LOST.store(true, Ordering::Relaxed);
    }
    let now = monotonic_ms();
    let last_hook_ms = LAST_INPUT_MONO_MS.load(Ordering::Relaxed);
    now.saturating_sub(last_hook_ms)
}

fn ensure_engine_thread_running() {
    if ENGINE_THREAD_STARTED
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    std::thread::spawn(|| loop {
        std::thread::sleep(std::time::Duration::from_millis(500));
        let collecting = IS_COLLECTING.load(Ordering::Relaxed);
        if !collecting {
            continue;
        }
        let now_mono = monotonic_ms();
        let now_wall = wall_ms();
        let idle_ms = read_authoritative_idle_ms();
        let threshold_sec = get_idle_threshold_seconds();
        let on_break = IS_ON_BREAK.load(Ordering::Relaxed);
        #[cfg(target_os = "windows")]
        let is_locked = win_hooks::check_screen_locked();
        #[cfg(not(target_os = "windows"))]
        let is_locked = current_screen_locked();
        let is_display_sleeping = current_display_sleeping();
        let is_suspended = WAS_SYSTEM_SUSPENDED.swap(false, Ordering::AcqRel);
        let perm_lost = PERMISSION_LOST.load(Ordering::Relaxed);

        if let Ok(mut engine) = state_engine().lock() {
            engine.advance(
                now_mono,
                now_wall,
                idle_ms,
                threshold_sec,
                collecting,
                on_break,
                is_locked,
                is_display_sleeping,
                is_suspended,
                perm_lost,
            );
        }
    });
}

pub fn start_collection() {
    ensure_engine_thread_running();
    // Idempotent: if already collecting during navigation or remount, preserve current minute bucket counters & idle state
    if IS_COLLECTING.load(Ordering::Relaxed) {
        set_lifecycle_state(if IS_ON_BREAK.load(Ordering::Relaxed) { "PAUSED" } else { "RUNNING" });
        return;
    }
    let now = monotonic_ms();
    let now_wall = wall_ms();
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
    LAST_WALL_MS.store(now_wall, Ordering::Relaxed);
    LAST_DRIFT_CHECK_MONO_MS.store(now, Ordering::Relaxed);
    IS_ON_BREAK.store(false, Ordering::Relaxed);
    PERMISSION_LOST.store(false, Ordering::Relaxed);
    IS_COLLECTING.store(true, Ordering::SeqCst);
    if let Ok(mut engine) = state_engine().lock() {
        engine.start(now, now_wall);
    }
    set_lifecycle_state("RUNNING");

    #[cfg(target_os = "windows")]
    win_hooks::ensure_hooks_running();
}

pub fn stop_collection() {
    let now_wall = wall_ms();
    IS_COLLECTING.store(false, Ordering::SeqCst);
    IS_ON_BREAK.store(false, Ordering::SeqCst);
    if let Ok(mut engine) = state_engine().lock() {
        engine.stop(now_wall);
    }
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
        let now_mono = monotonic_ms();
        let now_wall = wall_ms();
        let idle_ms = read_authoritative_idle_ms();
        let threshold_sec = get_idle_threshold_seconds();
        if let Ok(mut engine) = state_engine().lock() {
            engine.advance(
                now_mono,
                now_wall,
                idle_ms,
                threshold_sec,
                true,
                on_break,
                current_screen_locked(),
                current_display_sleeping(),
                false,
                PERMISSION_LOST.load(Ordering::Relaxed),
            );
        }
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
    pub last_input_at_ms: u64,
    pub idle_threshold_seconds: u64,
    pub current_state: TrackingMachineState,
    pub verification_status: VerificationStatus,
    pub session_active_seconds: u64,
    pub session_idle_seconds: u64,
    pub session_unclassified_seconds: u64,
    pub open_interval: Option<TrackingIntervalRecord>,
    pub active_app_name: Option<String>,
}

pub fn peek_live_activity() -> LiveActivityPeek {
    let now_wall = wall_ms();
    let collecting = IS_COLLECTING.load(Ordering::Relaxed);
    let on_break = IS_ON_BREAK.load(Ordering::Relaxed);
    let idle_ms = read_authoritative_idle_ms();
    let seconds_since_last_input = idle_ms / 1000;
    let last_input_at_ms = now_wall.saturating_sub(idle_ms);
    let threshold_sec = get_idle_threshold_seconds();

    let (current_state, verification_status, sess_act, sess_idl, sess_unc, open_interval) =
        if let Ok(mut engine) = state_engine().lock() {
            if collecting {
                engine.advance(
                    monotonic_ms(),
                    now_wall,
                    idle_ms,
                    threshold_sec,
                    collecting,
                    on_break,
                    current_screen_locked(),
                    current_display_sleeping(),
                    false,
                    PERMISSION_LOST.load(Ordering::Relaxed),
                );
            }
            (
                engine.current_state,
                engine.verification_status,
                engine.session_active_ms / 1000,
                engine.session_idle_ms / 1000,
                engine.session_unclassified_ms / 1000,
                engine.open_interval_snapshot(now_wall),
            )
        } else {
            (
                if collecting {
                    if on_break {
                        TrackingMachineState::Break
                    } else if seconds_since_last_input >= threshold_sec {
                        TrackingMachineState::Idle
                    } else {
                        TrackingMachineState::Active
                    }
                } else {
                    TrackingMachineState::ClockedOut
                },
                VerificationStatus::Verified,
                0,
                0,
                0,
                None,
            )
        };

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
        last_input_at_ms,
        idle_threshold_seconds: threshold_sec,
        current_state,
        verification_status,
        session_active_seconds: sess_act,
        session_idle_seconds: sess_idl,
        session_unclassified_seconds: sess_unc,
        open_interval,
        active_app_name: current_active_app(),
    }
}

pub fn take_snapshot_and_reset_bucket() -> ActivitySnapshot {
    let now = monotonic_ms();
    let now_wall = wall_ms();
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

    let idle_ms = read_authoritative_idle_ms();
    let seconds_since_last_input = idle_ms / 1000;
    let last_input_at_ms = now_wall.saturating_sub(idle_ms);
    let threshold_sec = get_idle_threshold_seconds();
    let sys = get_system_telemetry();

    let (
        active_seconds,
        idle_seconds,
        unclassified_seconds,
        sess_act,
        sess_idl,
        sess_unc,
        current_state,
        verification_status,
        open_interval,
        intervals,
    ) = if let Ok(mut engine) = state_engine().lock() {
        if collecting {
            engine.advance(
                now,
                now_wall,
                idle_ms,
                threshold_sec,
                collecting,
                on_break,
                sys.is_screen_locked,
                sys.is_display_sleeping,
                suspended,
                PERMISSION_LOST.load(Ordering::Relaxed),
            );
        }
        let (act, idl, unc, ivs) = engine.drain_bucket(now_wall);
        (
            act,
            idl,
            unc,
            engine.session_active_ms / 1000,
            engine.session_idle_ms / 1000,
            engine.session_unclassified_ms / 1000,
            engine.current_state,
            engine.verification_status,
            engine.open_interval_snapshot(now_wall),
            ivs,
        )
    } else {
        (0, 0, 0, 0, 0, 0, TrackingMachineState::ClockedOut, VerificationStatus::Verified, None, vec![])
    };

    ActivitySnapshot {
        keyboard_count: kb,
        mouse_click_count: clicks,
        mouse_movement_count: moves,
        mouse_scroll_count: scrolls,
        last_keyboard_at_ms: LAST_KEYBOARD_AT_MS.load(Ordering::Relaxed),
        last_mouse_at_ms: LAST_MOUSE_AT_MS.load(Ordering::Relaxed),
        last_input_at_ms,
        seconds_since_last_input,
        monotonic_elapsed_ms: elapsed_ms,
        active_seconds,
        idle_seconds,
        unclassified_seconds,
        session_active_seconds: sess_act,
        session_idle_seconds: sess_idl,
        session_unclassified_seconds: sess_unc,
        idle_threshold_seconds: threshold_sec,
        current_state,
        verification_status,
        open_interval,
        intervals,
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

    #[test]
    fn state_machine_grace_idle_accumulate_and_resume() {
        let mut engine = TrackingStateEngine::default();
        let t0_mono = 1_000_u64;
        let t0_wall = 1_700_000_000_000_u64;
        engine.start(t0_mono, t0_wall);

        // 0..9s: active grace period with 10s threshold
        for s in 1..=9 {
            engine.advance(t0_mono + s * 1000, t0_wall + s * 1000, s * 1000, 10, true, false, false, false, false, false);
            assert_eq!(engine.current_state, TrackingMachineState::Active);
            assert_eq!(engine.verification_status, VerificationStatus::Verified);
        }
        assert_eq!(engine.session_active_ms, 9_000);
        assert_eq!(engine.session_idle_ms, 0);

        // At 10s: transition to IDLE (without losing the initial idle interval)
        engine.advance(t0_mono + 10_000, t0_wall + 10_000, 10_000, 10, true, false, false, false, false, false);
        assert_eq!(engine.current_state, TrackingMachineState::Idle);
        assert_eq!(engine.session_idle_ms, 1_000);
        let idle_start_ms = engine.open_interval.as_ref().unwrap().start_at_ms;

        // Polling continuously up to 120s must NEVER restart the existing IDLE interval
        for s in 11..=120 {
            engine.advance(t0_mono + s * 1000, t0_wall + s * 1000, s * 1000, 10, true, false, false, false, false, false);
            assert_eq!(engine.current_state, TrackingMachineState::Idle);
            assert_eq!(engine.open_interval.as_ref().unwrap().start_at_ms, idle_start_ms);
        }
        assert_eq!(engine.session_idle_ms, 111_000);

        // Keyboard/mouse activity resumes at 121s: previous idle duration is preserved
        engine.advance(t0_mono + 121_000, t0_wall + 121_000, 100, 10, true, false, false, false, false, false);
        assert_eq!(engine.current_state, TrackingMachineState::Active);
        assert_eq!(engine.session_idle_ms, 111_000);
        assert_eq!(engine.closed_intervals.len(), 2);
        assert_eq!(engine.closed_intervals[1].state, TrackingMachineState::Idle);
        assert_eq!(engine.closed_intervals[1].duration_seconds, 111);
    }

    #[test]
    fn sleep_and_break_never_count_as_idle_or_active() {
        let mut engine = TrackingStateEngine::default();
        let t0_mono = 10_000_u64;
        let t0_wall = 1_700_000_000_000_u64;
        engine.start(t0_mono, t0_wall);

        // 5s active
        engine.advance(t0_mono + 5_000, t0_wall + 5_000, 5_000, 10, true, false, false, false, false, false);
        // 60s laptop sleep (wall jumped by 60s while mono only jumped by 1s)
        engine.advance(t0_mono + 6_000, t0_wall + 65_000, 65_000, 10, true, false, false, false, false, false);
        assert_eq!(engine.verification_status, VerificationStatus::Suspended);
        assert_eq!(engine.session_active_ms, 5_000);
        assert_eq!(engine.session_idle_ms, 0);

        // Break: never counted as active or idle
        engine.advance(t0_mono + 7_000, t0_wall + 66_000, 66_000, 10, true, true, false, false, false, false);
        assert_eq!(engine.current_state, TrackingMachineState::Break);
        assert_eq!(engine.session_active_ms, 5_000);
        assert_eq!(engine.session_idle_ms, 0);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_get_last_input_info_is_available() {
        let ms = win_hooks::os_idle_ms();
        assert!(ms.is_some(), "GetLastInputInfo must succeed on Windows");
    }
}

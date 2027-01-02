use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Notify;

const MONITOR_INTERVAL_MS: u64 = 450;
const BEHIND_WINDOWS_DEBOUNCE_MS: u64 = 900;
const STARTUP_GRACE_MS: u64 = 1200;
const DEEP_SLEEP_TRIM_DELAY_MS: u64 = 1500;
const INITIAL_CPU_SAMPLE_MS: u64 = 120;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct WindowPowerPayload {
    pub window: String,
    pub occluded: bool,
    pub reason: String,
    #[serde(rename = "miniplayerVisible")]
    pub miniplayer_visible: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct WindowPowerStateResponse {
    pub window: String,
    pub occluded: bool,
    pub reason: String,
    #[serde(rename = "miniplayerVisible")]
    pub miniplayer_visible: bool,
    pub deep_sleep_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppResourceUsage {
    pub total_ram_mb: f64,
    pub rust_ram_mb: f64,
    pub webview_ram_mb: f64,
    pub gpu_ram_mb: f64,
    pub cpu_percent: f64,
    pub process_count: usize,
    pub deep_sleep_active: bool,
    pub occlusion_reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct MemoryTrimResult {
    pub before_mb: f64,
    pub after_mb: f64,
    pub freed_mb: f64,
    pub process_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WindowTracker {
    occluded: bool,
    reason: &'static str,
    pending_behind_since: Option<Instant>,
    last_emitted: Option<(bool, &'static str, bool)>,
}

impl Default for WindowTracker {
    fn default() -> Self {
        Self {
            occluded: false,
            reason: "visible",
            pending_behind_since: None,
            last_emitted: None,
        }
    }
}

pub struct PowerState {
    deep_sleep_enabled: AtomicBool,
    main_ever_shown: AtomicBool,
    started_at: Instant,
    trackers: Mutex<HashMap<&'static str, WindowTracker>>,
    miniplayer_visible: AtomicBool,
    trim_generation: AtomicU64,
    notify: Notify,
    cpu_prev: tokio::sync::Mutex<Option<(Instant, HashMap<u32, u64>)>>,
}

impl PowerState {
    pub fn new(deep_sleep_enabled: bool, start_minimized: bool) -> Self {
        let mut map = HashMap::new();
        map.insert("main", WindowTracker::default());
        Self {
            deep_sleep_enabled: AtomicBool::new(deep_sleep_enabled),
            main_ever_shown: AtomicBool::new(start_minimized),
            started_at: Instant::now(),
            trackers: Mutex::new(map),
            miniplayer_visible: AtomicBool::new(false),
            trim_generation: AtomicU64::new(0),
            notify: Notify::new(),
            cpu_prev: tokio::sync::Mutex::new(None),
        }
    }

    pub fn is_deep_sleep_enabled(&self) -> bool {
        self.deep_sleep_enabled.load(Ordering::Acquire)
    }

    pub fn set_deep_sleep_enabled_inner(&self, enabled: bool) {
        self.deep_sleep_enabled.store(enabled, Ordering::SeqCst);
        if !enabled {
            self.trim_generation.fetch_add(1, Ordering::SeqCst);
        }
        self.notify.notify_one();
    }

    pub fn notify_check(&self) {
        self.notify.notify_one();
    }

    pub fn should_run_delayed_trim(&self, expected_gen: u64) -> bool {
        if !self.is_deep_sleep_enabled() {
            return false;
        }
        if self.trim_generation.load(Ordering::SeqCst) != expected_gen {
            return false;
        }
        self.trackers
            .lock()
            .ok()
            .and_then(|g| g.get("main").map(|t| t.occluded))
            .unwrap_or(false)
    }

    pub fn current_window_state(&self, label: &str) -> WindowPowerStateResponse {
        let key = if label == "miniplayer" {
            "miniplayer"
        } else {
            "main"
        };
        let (occluded, reason) = self
            .trackers
            .lock()
            .ok()
            .and_then(|g| g.get(key).map(|t| (t.occluded, t.reason)))
            .unwrap_or((false, "visible"));
        WindowPowerStateResponse {
            window: key.to_string(),
            occluded,
            reason: reason.to_string(),
            miniplayer_visible: self.miniplayer_visible.load(Ordering::Acquire),
            deep_sleep_enabled: self.is_deep_sleep_enabled(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct TransitionEval {
    occluded: bool,
    reason: &'static str,
    pending_behind_since: Option<Instant>,
    entered_sleep: bool,
    woke_up: bool,
}

fn evaluate_occlusion_transition(
    deep_sleep_enabled: bool,
    raw: (bool, &'static str),
    tracker: WindowTracker,
    now: Instant,
    debounce: Duration,
) -> TransitionEval {
    if !deep_sleep_enabled {
        let woke_up = tracker.occluded;
        return TransitionEval {
            occluded: false,
            reason: "visible",
            pending_behind_since: None,
            entered_sleep: false,
            woke_up,
        };
    }

    match raw {
        (false, _) => TransitionEval {
            occluded: false,
            reason: "visible",
            pending_behind_since: None,
            entered_sleep: false,
            woke_up: tracker.occluded,
        },
        (true, "behind_windows") => {
            if tracker.occluded && tracker.reason == "behind_windows" {
                return TransitionEval {
                    occluded: true,
                    reason: "behind_windows",
                    pending_behind_since: None,
                    entered_sleep: false,
                    woke_up: false,
                };
            }
            let since = tracker.pending_behind_since.unwrap_or(now);
            if now.saturating_duration_since(since) >= debounce {
                TransitionEval {
                    occluded: true,
                    reason: "behind_windows",
                    pending_behind_since: None,
                    entered_sleep: !tracker.occluded,
                    woke_up: false,
                }
            } else {
                TransitionEval {
                    occluded: tracker.occluded,
                    reason: tracker.reason,
                    pending_behind_since: Some(since),
                    entered_sleep: false,
                    woke_up: false,
                }
            }
        }
        (true, reason) => TransitionEval {
            occluded: true,
            reason,
            pending_behind_since: None,
            entered_sleep: !tracker.occluded,
            woke_up: false,
        },
    }
}

fn apply_startup_grace(
    raw: (bool, &'static str),
    main_ever_shown: &AtomicBool,
    elapsed_since_start: Duration,
    grace: Duration,
) -> (bool, &'static str) {
    if !raw.0 {
        main_ever_shown.store(true, Ordering::Release);
        return raw;
    }
    if !main_ever_shown.load(Ordering::Acquire)
        && elapsed_since_start < grace
        && raw.1 == "tray"
    {
        return (false, "visible");
    }
    if elapsed_since_start >= grace {
        main_ever_shown.store(true, Ordering::Release);
    }
    raw
}

fn collect_process_tree_from_entries(root_pid: u32, entries: &[(u32, u32)]) -> Vec<u32> {
    let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
    for &(pid, parent_pid) in entries {
        if pid != 0 && pid != parent_pid {
            children_map.entry(parent_pid).or_default().push(pid);
        }
    }

    let mut result = Vec::new();
    let mut visited = HashSet::new();
    let mut queue = VecDeque::new();
    if visited.insert(root_pid) {
        result.push(root_pid);
        queue.push_back(root_pid);
    }

    while let Some(curr) = queue.pop_front() {
        if let Some(children) = children_map.get(&curr) {
            for &child in children {
                if visited.insert(child) {
                    result.push(child);
                    queue.push_back(child);
                }
            }
        }
    }
    result
}

fn compute_cpu_percent(
    prev: &HashMap<u32, u64>,
    curr: &HashMap<u32, u64>,
    elapsed: Duration,
    num_cpus: usize,
) -> f64 {
    let elapsed_100ns = elapsed.as_secs_f64() * 10_000_000.0;
    if elapsed_100ns <= 0.0 {
        return 0.0;
    }
    let cpus = num_cpus.max(1) as f64;
    let mut delta_100ns: u64 = 0;
    for (pid, &curr_time) in curr {
        if let Some(&prev_time) = prev.get(pid) {
            delta_100ns = delta_100ns.saturating_add(curr_time.saturating_sub(prev_time));
        }
    }
    let pct = (delta_100ns as f64 / (elapsed_100ns * cpus)) * 100.0;
    if pct.is_finite() {
        pct.clamp(0.0, 100.0)
    } else {
        0.0
    }
}

pub fn notify_window_event(app: &AppHandle) {
    if let Some(state) = app.try_state::<Arc<PowerState>>() {
        state.notify_check();
    }
}

pub fn init_power_monitor(app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn(async move {
            let Some(power) = app.try_state::<Arc<PowerState>>().map(|s| Arc::clone(&s)) else {
                tracing::warn!("[Power] PowerState not managed; power monitor not started");
                return;
            };
            let mut interval =
                tokio::time::interval(Duration::from_millis(MONITOR_INTERVAL_MS));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                tokio::select! {
                    _ = interval.tick() => {}
                    _ = power.notify.notified() => {}
                }
                evaluate_windows_tick(&app, &power);
            }
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
    }
}

#[cfg(target_os = "windows")]
fn evaluate_windows_tick(app: &AppHandle, power: &Arc<PowerState>) {
    let deep_sleep = power.is_deep_sleep_enabled();
    let now = Instant::now();
    let debounce = Duration::from_millis(BEHIND_WINDOWS_DEBOUNCE_MS);
    let grace = Duration::from_millis(STARTUP_GRACE_MS);

    let main_raw = if let Some(win) = app.get_webview_window("main") {
        let raw = match win.hwnd() {
            Ok(hwnd_raw) => imp::is_window_completely_occluded_raw(hwnd_raw.0 as isize),
            Err(_) => (false, "visible"),
        };
        Some(apply_startup_grace(
            raw,
            &power.main_ever_shown,
            power.started_at.elapsed(),
            grace,
        ))
    } else {
        None
    };

    let mini_raw = if let Some(win) = app.get_webview_window("miniplayer") {
        let raw = match win.hwnd() {
            Ok(hwnd_raw) => imp::is_window_completely_occluded_raw(hwnd_raw.0 as isize),
            Err(_) => (false, "visible"),
        };
        Some(raw)
    } else {
        None
    };

    let miniplayer_visible_now = matches!(mini_raw, Some((false, _)));
    power
        .miniplayer_visible
        .store(miniplayer_visible_now, Ordering::Release);

    let mut emits: Vec<WindowPowerPayload> = Vec::new();
    let mut schedule_trim_gen: Option<u64> = None;

    if let Ok(mut guard) = power.trackers.lock() {
        if let Some(raw) = main_raw {
            let entry = guard.entry("main").or_default();
            let eval = evaluate_occlusion_transition(deep_sleep, raw, *entry, now, debounce);
            entry.occluded = eval.occluded;
            entry.reason = eval.reason;
            entry.pending_behind_since = eval.pending_behind_since;

            if eval.woke_up {
                power.trim_generation.fetch_add(1, Ordering::SeqCst);
            } else if eval.entered_sleep {
                let gen = power.trim_generation.fetch_add(1, Ordering::SeqCst).wrapping_add(1);
                schedule_trim_gen = Some(gen);
            }

            let sig = (eval.occluded, eval.reason, miniplayer_visible_now);
            if entry.last_emitted != Some(sig) {
                entry.last_emitted = Some(sig);
                emits.push(WindowPowerPayload {
                    window: "main".to_string(),
                    occluded: eval.occluded,
                    reason: eval.reason.to_string(),
                    miniplayer_visible: miniplayer_visible_now,
                });
            }
        }

        if let Some(raw) = mini_raw {
            let entry = guard.entry("miniplayer").or_default();
            let eval = evaluate_occlusion_transition(deep_sleep, raw, *entry, now, debounce);
            entry.occluded = eval.occluded;
            entry.reason = eval.reason;
            entry.pending_behind_since = eval.pending_behind_since;

            let sig = (eval.occluded, eval.reason, miniplayer_visible_now);
            if entry.last_emitted != Some(sig) {
                entry.last_emitted = Some(sig);
                emits.push(WindowPowerPayload {
                    window: "miniplayer".to_string(),
                    occluded: eval.occluded,
                    reason: eval.reason.to_string(),
                    miniplayer_visible: miniplayer_visible_now,
                });
            }
        } else {
            guard.remove("miniplayer");
        }
    }

    for payload in emits {
        tracing::info!(
            "[Power] window={} occluded={} reason={} miniplayerVisible={}",
            payload.window,
            payload.occluded,
            payload.reason,
            payload.miniplayer_visible
        );
        let _ = app.emit("aether://window-power", &payload);
    }

    if let Some(gen) = schedule_trim_gen {
        let power_clone = Arc::clone(power);
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(DEEP_SLEEP_TRIM_DELAY_MS)).await;
            if power_clone.should_run_delayed_trim(gen) {
                if let Ok(res) = tokio::task::spawn_blocking(imp::trim_process_memory).await {
                    tracing::info!(
                        "[Power] Deep sleep memory trim freed {:.1} MB ({:.1} -> {:.1} MB across {} processes)",
                        res.freed_mb,
                        res.before_mb,
                        res.after_mb,
                        res.process_count
                    );
                }
            }
        });
    }
}

#[tauri::command]
pub async fn get_app_resource_usage(
    power: State<'_, Arc<PowerState>>,
) -> Result<AppResourceUsage, String> {
    let power_ref = Arc::clone(&power);
    imp::get_app_resource_usage_impl(power_ref).await
}

#[tauri::command]
pub async fn trim_app_memory() -> Result<MemoryTrimResult, String> {
    tokio::task::spawn_blocking(imp::trim_process_memory)
        .await
        .map_err(|e| format!("Memory trim task failed: {e}"))
}

#[tauri::command]
pub async fn get_window_power_state(
    power: State<'_, Arc<PowerState>>,
    window: Option<String>,
) -> Result<WindowPowerStateResponse, String> {
    let label = window.as_deref().unwrap_or("main");
    Ok(power.current_window_state(label))
}

#[tauri::command]
pub async fn set_deep_sleep_enabled(
    power: State<'_, Arc<PowerState>>,
    enabled: bool,
) -> Result<(), String> {
    power.set_deep_sleep_enabled_inner(enabled);
    tracing::info!("[Power] deep_sleep_enabled={}", enabled);
    Ok(())
}

#[cfg(target_os = "windows")]
mod imp {
    use super::*;
    use std::ffi::c_void;
    use std::mem::size_of;

    use windows::core::{PCSTR, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, HWND, RECT};
    use windows::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows::Win32::Graphics::Gdi::{
        CombineRgn, CreateRectRgnIndirect, DeleteObject, GetMonitorInfoW, MonitorFromWindow,
        HGDIOBJ, HRGN, MONITORINFO, MONITOR_DEFAULTTONEAREST, NULLREGION, RGN_DIFF,
    };
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
    use windows::Win32::System::ProcessStatus::{
        K32EmptyWorkingSet, K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS,
        PROCESS_MEMORY_COUNTERS_EX,
    };
    use windows::Win32::System::Threading::{
        GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetLayeredWindowAttributes, GetWindow, GetWindowLongW, GetWindowRect,
        IsIconic, IsWindow, IsWindowVisible, GWL_EXSTYLE, GW_HWNDPREV, LWA_ALPHA, LWA_COLORKEY,
        WS_EX_LAYERED, WS_EX_TRANSPARENT,
    };

    const MAX_Z_ORDER_STEPS: usize = 2048;
    const PROCESS_COMMAND_LINE_INFORMATION: u32 = 60;
    const STATUS_INFO_LENGTH_MISMATCH: i32 = 0xC000_0004_u32 as i32;

    struct OwnedRgn(HRGN);

    impl Drop for OwnedRgn {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(self.0 .0));
                }
            }
        }
    }

    struct OwnedHandle(HANDLE);

    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = CloseHandle(self.0);
                }
            }
        }
    }

    #[repr(C)]
    struct UnicodeString {
        length: u16,
        maximum_length: u16,
        buffer: *const u16,
    }

    type NtQueryInformationProcessFn = unsafe extern "system" fn(
        process_handle: HANDLE,
        process_information_class: u32,
        process_information: *mut c_void,
        process_information_length: u32,
        return_length: *mut u32,
    ) -> i32;

    fn get_window_bounds(hwnd: HWND) -> Option<RECT> {
        unsafe {
            let mut rect = RECT::default();
            if DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut rect as *mut RECT as *mut c_void,
                size_of::<RECT>() as u32,
            )
            .is_ok()
            {
                return Some(rect);
            }
            if GetWindowRect(hwnd, &mut rect).is_ok() {
                return Some(rect);
            }
            None
        }
    }

    fn is_window_cloaked(hwnd: HWND) -> bool {
        unsafe {
            let mut cloaked: u32 = 0;
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                size_of::<u32>() as u32,
            )
            .is_ok()
                && cloaked != 0
        }
    }

    fn clamp_to_monitor(hwnd: HWND, rect: RECT) -> RECT {
        unsafe {
            let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            if hmon.is_invalid() {
                return rect;
            }
            let mut mi = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(hmon, &mut mi).as_bool() {
                return rect;
            }
            let work = mi.rcWork;
            let clamp = if work.right > work.left && work.bottom > work.top {
                work
            } else {
                mi.rcMonitor
            };
            RECT {
                left: rect.left.max(clamp.left),
                top: rect.top.max(clamp.top),
                right: rect.right.min(clamp.right),
                bottom: rect.bottom.min(clamp.bottom),
            }
        }
    }

    fn should_skip_overlay_window(cur: HWND) -> bool {
        unsafe {
            if !IsWindowVisible(cur).as_bool() || IsIconic(cur).as_bool() {
                return true;
            }
            if is_window_cloaked(cur) {
                return true;
            }
            let ex_style = GetWindowLongW(cur, GWL_EXSTYLE) as u32;
            if (ex_style & WS_EX_TRANSPARENT.0) != 0 {
                return true;
            }
            if (ex_style & WS_EX_LAYERED.0) != 0 {
                let mut alpha: u8 = 0;
                let mut flags = windows::Win32::UI::WindowsAndMessaging::LAYERED_WINDOW_ATTRIBUTES_FLAGS(0);
                if GetLayeredWindowAttributes(cur, None, Some(&mut alpha), Some(&mut flags)).is_err()
                {
                    return true;
                }
                if (flags.0 & LWA_ALPHA.0) == 0 || alpha < 250 || (flags.0 & LWA_COLORKEY.0) != 0 {
                    return true;
                }
            }
            let mut class_buf = [0u16; 128];
            let len = GetClassNameW(cur, &mut class_buf);
            if len > 0 {
                let class_name = String::from_utf16_lossy(&class_buf[..len as usize]);
                if class_name == "Shell_TrayWnd" || class_name == "Shell_SecondaryTrayWnd" {
                    return true;
                }
            }
            false
        }
    }

    pub fn is_window_completely_occluded_raw(hwnd_raw: isize) -> (bool, &'static str) {
        if hwnd_raw == 0 {
            return (true, "tray");
        }
        let hwnd = HWND(hwnd_raw as *mut c_void);
        is_window_completely_occluded(hwnd)
    }

    pub fn is_window_completely_occluded(hwnd: HWND) -> (bool, &'static str) {
        unsafe {
            if !IsWindow(hwnd).as_bool() || !IsWindowVisible(hwnd).as_bool() {
                return (true, "tray");
            }
            if IsIconic(hwnd).as_bool() {
                return (true, "minimized");
            }
            if is_window_cloaked(hwnd) {
                return (true, "cloaked");
            }
            let Some(win_rect) = get_window_bounds(hwnd) else {
                return (false, "visible");
            };
            let clamped = clamp_to_monitor(hwnd, win_rect);
            if clamped.right <= clamped.left || clamped.bottom <= clamped.top {
                return (true, "behind_windows");
            }

            let vis_rgn = OwnedRgn(CreateRectRgnIndirect(&clamped));
            if vis_rgn.0.is_invalid() {
                return (false, "visible");
            }

            let mut cur = hwnd;
            for _ in 0..MAX_Z_ORDER_STEPS {
                let Ok(prev) = GetWindow(cur, GW_HWNDPREV) else {
                    break;
                };
                if prev.0.is_null() {
                    break;
                }
                cur = prev;

                if should_skip_overlay_window(cur) {
                    continue;
                }
                let Some(other_rect) = get_window_bounds(cur) else {
                    continue;
                };
                if other_rect.right <= other_rect.left || other_rect.bottom <= other_rect.top {
                    continue;
                }
                let other_rgn = OwnedRgn(CreateRectRgnIndirect(&other_rect));
                if other_rgn.0.is_invalid() {
                    continue;
                }
                let res = CombineRgn(vis_rgn.0, vis_rgn.0, other_rgn.0, RGN_DIFF);
                drop(other_rgn);
                if res == NULLREGION {
                    return (true, "behind_windows");
                }
            }

            (false, "visible")
        }
    }

    fn collect_process_tree_pids(root_pid: u32) -> Vec<u32> {
        unsafe {
            let Ok(snap_raw) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return vec![root_pid];
            };
            let snap = OwnedHandle(snap_raw);
            let mut pe = PROCESSENTRY32W {
                dwSize: size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            let mut entries = Vec::new();
            if Process32FirstW(snap.0, &mut pe).is_ok() {
                loop {
                    entries.push((pe.th32ProcessID, pe.th32ParentProcessID));
                    if Process32NextW(snap.0, &mut pe).is_err() {
                        break;
                    }
                }
            }
            collect_process_tree_from_entries(root_pid, &entries)
        }
    }

    fn get_working_set_bytes(handle: HANDLE) -> u64 {
        unsafe {
            let mut pmc = PROCESS_MEMORY_COUNTERS_EX {
                cb: size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
                ..Default::default()
            };
            if K32GetProcessMemoryInfo(
                handle,
                &mut pmc as *mut PROCESS_MEMORY_COUNTERS_EX as *mut PROCESS_MEMORY_COUNTERS,
                size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32,
            )
            .as_bool()
            {
                pmc.WorkingSetSize as u64
            } else {
                0
            }
        }
    }

    fn filetime_to_100ns(ft: FILETIME) -> u64 {
        ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
    }

    fn get_process_cpu_100ns(handle: HANDLE) -> Option<u64> {
        unsafe {
            let mut create = FILETIME::default();
            let mut exit = FILETIME::default();
            let mut kernel = FILETIME::default();
            let mut user = FILETIME::default();
            if GetProcessTimes(handle, &mut create, &mut exit, &mut kernel, &mut user).is_ok() {
                Some(filetime_to_100ns(kernel).saturating_add(filetime_to_100ns(user)))
            } else {
                None
            }
        }
    }

    fn nt_query_info_fn() -> Option<NtQueryInformationProcessFn> {
        unsafe {
            let mod_name: Vec<u16> = "ntdll.dll\0".encode_utf16().collect();
            let hmod = GetModuleHandleW(PCWSTR(mod_name.as_ptr())).ok()?;
            let proc = GetProcAddress(hmod, PCSTR(b"NtQueryInformationProcess\0".as_ptr()))?;
            Some(std::mem::transmute::<_, NtQueryInformationProcessFn>(proc))
        }
    }

    fn is_gpu_process(handle: HANDLE, query_fn: Option<NtQueryInformationProcessFn>) -> bool {
        let Some(nt_query) = query_fn else {
            return false;
        };
        unsafe {
            let mut buf = vec![0u8; 4096];
            let mut ret_len: u32 = 0;
            let mut status = nt_query(
                handle,
                PROCESS_COMMAND_LINE_INFORMATION,
                buf.as_mut_ptr() as *mut c_void,
                buf.len() as u32,
                &mut ret_len,
            );
            if status == STATUS_INFO_LENGTH_MISMATCH && (ret_len as usize) > buf.len() {
                buf.resize(ret_len as usize, 0);
                status = nt_query(
                    handle,
                    PROCESS_COMMAND_LINE_INFORMATION,
                    buf.as_mut_ptr() as *mut c_void,
                    buf.len() as u32,
                    &mut ret_len,
                );
            }
            if status < 0 || buf.len() < size_of::<UnicodeString>() {
                return false;
            }
            let us = &*(buf.as_ptr() as *const UnicodeString);
            if us.buffer.is_null() || us.length == 0 || (us.length % 2) != 0 {
                return false;
            }
            let base = buf.as_ptr() as usize;
            let end = base + buf.len();
            let ptr_addr = us.buffer as usize;
            let byte_len = us.length as usize;
            if ptr_addr < base || ptr_addr.saturating_add(byte_len) > end {
                return false;
            }
            let wide = std::slice::from_raw_parts(us.buffer, byte_len / 2);
            let cmd = String::from_utf16_lossy(wide);
            cmd.contains("--type=gpu-process")
        }
    }

    pub fn trim_process_memory() -> MemoryTrimResult {
        let root_pid = std::process::id();
        let pids = collect_process_tree_pids(root_pid);
        let mut before_bytes: u64 = 0;
        let mut after_bytes: u64 = 0;
        let mut active_count: usize = 0;

        for pid in pids {
            unsafe {
                let Ok(handle_raw) = OpenProcess(
                    PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION,
                    false,
                    pid,
                ) else {
                    continue;
                };
                let handle = OwnedHandle(handle_raw);
                active_count += 1;
                before_bytes = before_bytes.saturating_add(get_working_set_bytes(handle.0));
                let _ = K32EmptyWorkingSet(handle.0);
                after_bytes = after_bytes.saturating_add(get_working_set_bytes(handle.0));
            }
        }

        let before_mb = before_bytes as f64 / (1024.0 * 1024.0);
        let after_mb = after_bytes as f64 / (1024.0 * 1024.0);
        let freed_mb = (before_mb - after_mb).max(0.0);

        MemoryTrimResult {
            before_mb,
            after_mb,
            freed_mb,
            process_count: active_count,
        }
    }

    fn sample_cpu_times(pids: &[u32]) -> HashMap<u32, u64> {
        let mut map = HashMap::with_capacity(pids.len());
        for &pid in pids {
            unsafe {
                let Ok(handle_raw) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                else {
                    continue;
                };
                let handle = OwnedHandle(handle_raw);
                if let Some(t) = get_process_cpu_100ns(handle.0) {
                    map.insert(pid, t);
                }
            }
        }
        map
    }

    fn sample_memory_snapshot(root_pid: u32, pids: &[u32]) -> (u64, u64, u64, usize) {
        let query_fn = nt_query_info_fn();
        let mut rust_bytes: u64 = 0;
        let mut webview_bytes: u64 = 0;
        let mut gpu_bytes: u64 = 0;
        let mut active_count: usize = 0;

        for &pid in pids {
            unsafe {
                let Ok(handle_raw) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
                else {
                    continue;
                };
                let handle = OwnedHandle(handle_raw);
                active_count += 1;
                let ws = get_working_set_bytes(handle.0);
                if pid == root_pid {
                    rust_bytes = rust_bytes.saturating_add(ws);
                } else {
                    webview_bytes = webview_bytes.saturating_add(ws);
                    if is_gpu_process(handle.0, query_fn) {
                        gpu_bytes = gpu_bytes.saturating_add(ws);
                    }
                }
            }
        }

        (rust_bytes, webview_bytes, gpu_bytes, active_count)
    }

    pub async fn get_app_resource_usage_impl(
        power: Arc<PowerState>,
    ) -> Result<AppResourceUsage, String> {
        let root_pid = std::process::id();

        let need_initial_sample = {
            let guard = power.cpu_prev.lock().await;
            guard.is_none()
        };

        if need_initial_sample {
            let sample1 = tokio::task::spawn_blocking(move || {
                let pids = collect_process_tree_pids(root_pid);
                (Instant::now(), sample_cpu_times(&pids))
            })
            .await
            .map_err(|e| format!("CPU sample 1 failed: {e}"))?;

            {
                let mut guard = power.cpu_prev.lock().await;
                if guard.is_none() {
                    *guard = Some(sample1);
                }
            }
            tokio::time::sleep(Duration::from_millis(INITIAL_CPU_SAMPLE_MS)).await;
        }

        let (rust_bytes, webview_bytes, gpu_bytes, process_count, cpu_now_ts, cpu_now_map) =
            tokio::task::spawn_blocking(move || {
                let pids = collect_process_tree_pids(root_pid);
                let (r_b, w_b, g_b, cnt) = sample_memory_snapshot(root_pid, &pids);
                let ts = Instant::now();
                let cpu_map = sample_cpu_times(&pids);
                (r_b, w_b, g_b, cnt, ts, cpu_map)
            })
            .await
            .map_err(|e| format!("Resource usage snapshot failed: {e}"))?;

        let num_cpus = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1);

        let cpu_percent = {
            let mut guard = power.cpu_prev.lock().await;
            let pct = match guard.as_ref() {
                Some((prev_ts, prev_map)) => {
                    let elapsed = cpu_now_ts.saturating_duration_since(*prev_ts);
                    compute_cpu_percent(prev_map, &cpu_now_map, elapsed, num_cpus)
                }
                None => 0.0,
            };
            *guard = Some((cpu_now_ts, cpu_now_map));
            pct
        };

        let rust_ram_mb = rust_bytes as f64 / (1024.0 * 1024.0);
        let webview_ram_mb = webview_bytes as f64 / (1024.0 * 1024.0);
        let gpu_ram_mb = gpu_bytes as f64 / (1024.0 * 1024.0);
        let total_ram_mb = rust_ram_mb + webview_ram_mb;

        let main_state = power.current_window_state("main");

        Ok(AppResourceUsage {
            total_ram_mb,
            rust_ram_mb,
            webview_ram_mb,
            gpu_ram_mb,
            cpu_percent,
            process_count,
            deep_sleep_active: main_state.occluded && main_state.deep_sleep_enabled,
            occlusion_reason: main_state.reason,
        })
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use super::*;

    pub fn trim_process_memory() -> MemoryTrimResult {
        MemoryTrimResult {
            before_mb: 0.0,
            after_mb: 0.0,
            freed_mb: 0.0,
            process_count: 0,
        }
    }

    pub async fn get_app_resource_usage_impl(
        power: Arc<PowerState>,
    ) -> Result<AppResourceUsage, String> {
        let main_state = power.current_window_state("main");
        Ok(AppResourceUsage {
            total_ram_mb: 0.0,
            rust_ram_mb: 0.0,
            webview_ram_mb: 0.0,
            gpu_ram_mb: 0.0,
            cpu_percent: 0.0,
            process_count: 1,
            deep_sleep_active: false,
            occlusion_reason: main_state.reason,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cpu_delta_clamps_and_computes_correctly() {
        let mut prev = HashMap::new();
        prev.insert(100, 1_000_000);
        prev.insert(200, 2_000_000);

        let mut curr = HashMap::new();
        // +2,000,000 100ns units (= 0.2s) over 1.0s on 4 CPUs = 5.0%
        curr.insert(100, 2_500_000);
        curr.insert(200, 2_500_000);
        curr.insert(300, 9_999_999); // newly spawned PID without baseline is ignored

        let pct = compute_cpu_percent(&prev, &curr, Duration::from_secs(1), 4);
        assert!((pct - 5.0).abs() < 1e-6, "expected 5.0%, got {pct}");

        // Over-100% spike clamps cleanly to 100.0
        let mut huge = HashMap::new();
        huge.insert(100, 100_000_000);
        let clamped = compute_cpu_percent(&prev, &huge, Duration::from_millis(100), 1);
        assert_eq!(clamped, 100.0);

        // Zero elapsed returns 0.0 instead of NaN/inf
        let zero_elapsed = compute_cpu_percent(&prev, &huge, Duration::ZERO, 4);
        assert_eq!(zero_elapsed, 0.0);
    }

    #[test]
    fn process_tree_bfs_discovers_descendants_without_cycles() {
        let entries = vec![
            (10, 1),   // root
            (20, 10),  // child
            (30, 10),  // child
            (40, 20),  // grandchild
            (50, 40),  // great-grandchild
            (60, 999), // unrelated process
            (20, 40),  // cycle back to 20 should not loop
            (10, 10),  // self-parent
        ];

        let tree = collect_process_tree_from_entries(10, &entries);
        assert_eq!(tree, vec![10, 20, 30, 40, 50]);
    }

    #[test]
    fn occlusion_debounce_and_instant_wake_state_machine() {
        let t0 = Instant::now();
        let debounce = Duration::from_millis(900);
        let mut tracker = WindowTracker::default();

        // First behind_windows observation starts debounce, stays visible
        let e1 = evaluate_occlusion_transition(true, (true, "behind_windows"), tracker, t0, debounce);
        assert!(!e1.occluded);
        assert_eq!(e1.reason, "visible");
        assert_eq!(e1.pending_behind_since, Some(t0));
        assert!(!e1.entered_sleep);

        tracker.occluded = e1.occluded;
        tracker.reason = e1.reason;
        tracker.pending_behind_since = e1.pending_behind_since;

        // At 500ms (< 900ms), still visible
        let e2 = evaluate_occlusion_transition(
            true,
            (true, "behind_windows"),
            tracker,
            t0 + Duration::from_millis(500),
            debounce,
        );
        assert!(!e2.occluded);
        assert_eq!(e2.pending_behind_since, Some(t0));

        // At 950ms (>= 900ms), enters behind_windows deep sleep
        let e3 = evaluate_occlusion_transition(
            true,
            (true, "behind_windows"),
            tracker,
            t0 + Duration::from_millis(950),
            debounce,
        );
        assert!(e3.occluded);
        assert_eq!(e3.reason, "behind_windows");
        assert!(e3.entered_sleep);
        assert!(e3.pending_behind_since.is_none());

        tracker.occluded = e3.occluded;
        tracker.reason = e3.reason;
        tracker.pending_behind_since = e3.pending_behind_since;

        // Instant 0ms wake when visible
        let e4 = evaluate_occlusion_transition(
            true,
            (false, "visible"),
            tracker,
            t0 + Duration::from_millis(960),
            debounce,
        );
        assert!(!e4.occluded);
        assert_eq!(e4.reason, "visible");
        assert!(e4.woke_up);

        // Instant 0ms sleep for minimized / tray / cloaked
        tracker = WindowTracker::default();
        let e5 = evaluate_occlusion_transition(true, (true, "minimized"), tracker, t0, debounce);
        assert!(e5.occluded);
        assert_eq!(e5.reason, "minimized");
        assert!(e5.entered_sleep);

        // Disabling deep sleep forces immediate wake
        tracker.occluded = true;
        tracker.reason = "tray";
        let e6 = evaluate_occlusion_transition(false, (true, "tray"), tracker, t0, debounce);
        assert!(!e6.occluded);
        assert_eq!(e6.reason, "visible");
        assert!(e6.woke_up);
    }

    #[test]
    fn startup_grace_prevents_initial_hidden_flash() {
        let shown = AtomicBool::new(false);
        let grace = Duration::from_millis(1200);

        // Within 1200ms while not yet shown, "tray" is masked as "visible"
        let r1 = apply_startup_grace((true, "tray"), &shown, Duration::from_millis(300), grace);
        assert_eq!(r1, (false, "visible"));
        assert!(!shown.load(Ordering::Acquire));

        // "minimized" is NOT masked by tray grace
        let r2 = apply_startup_grace((true, "minimized"), &shown, Duration::from_millis(300), grace);
        assert_eq!(r2, (true, "minimized"));

        // After 1200ms grace expires, "tray" applies immediately
        let r3 = apply_startup_grace((true, "tray"), &shown, Duration::from_millis(1250), grace);
        assert_eq!(r3, (true, "tray"));
        assert!(shown.load(Ordering::Acquire));

        // Once shown as visible, subsequent "tray" (close-to-tray) applies immediately even < 1200ms
        let shown2 = AtomicBool::new(false);
        let r4 = apply_startup_grace((false, "visible"), &shown2, Duration::from_millis(650), grace);
        assert_eq!(r4, (false, "visible"));
        assert!(shown2.load(Ordering::Acquire));
        let r5 = apply_startup_grace((true, "tray"), &shown2, Duration::from_millis(700), grace);
        assert_eq!(r5, (true, "tray"));
    }
}

use tauri::AppHandle;

#[cfg(target_os = "windows")]
mod imp {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use once_cell::sync::Lazy;
    use tauri::{AppHandle, Emitter};
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER,
        KEY_SET_VALUE, REG_SZ,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, VK_LEFT, VK_RIGHT,
        VK_SPACE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        PeekMessageW, MSG, PM_REMOVE, WM_HOTKEY,
    };

    const HK_PLAY_PAUSE: i32 = 1;
    const HK_NEXT: i32 = 2;
    const HK_PREV: i32 = 3;

    static HOTKEY_STOP_FLAG: Lazy<Mutex<Option<Arc<AtomicBool>>>> = Lazy::new(|| Mutex::new(None));

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn set_launch_on_startup(mode: &str) -> Result<(), String> {
        let subkey = to_wide_null("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
        let value_name = to_wide_null("Aether");

        unsafe {
            let mut hkey = HKEY::default();
            let open_res = RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(subkey.as_ptr()),
                0,
                KEY_SET_VALUE,
                &mut hkey,
            );
            if open_res != ERROR_SUCCESS {
                return Err(format!(
                    "Failed to open Windows Run registry key (code={})",
                    open_res.0
                ));
            }

            let result = match mode {
                "off" => {
                    let del_res = RegDeleteValueW(hkey, PCWSTR(value_name.as_ptr()));
                    if del_res == ERROR_SUCCESS || del_res == ERROR_FILE_NOT_FOUND {
                        tracing::info!("[Startup] Removed Aether from Windows Run registry");
                        Ok(())
                    } else {
                        Err(format!(
                            "Failed to delete Windows Run registry value (code={})",
                            del_res.0
                        ))
                    }
                }
                "on" | "minimized" => {
                    let exe_path = std::env::current_exe()
                        .map_err(|e| format!("Failed to resolve current_exe: {e}"))?
                        .to_string_lossy()
                        .to_string();
                    let cmd = if mode == "minimized" {
                        format!("\"{exe_path}\" --minimized")
                    } else {
                        format!("\"{exe_path}\"")
                    };
                    let wide_cmd = to_wide_null(&cmd);
                    let byte_slice = std::slice::from_raw_parts(
                        wide_cmd.as_ptr() as *const u8,
                        wide_cmd.len() * std::mem::size_of::<u16>(),
                    );
                    let set_res = RegSetValueExW(
                        hkey,
                        PCWSTR(value_name.as_ptr()),
                        0,
                        REG_SZ,
                        Some(byte_slice),
                    );
                    if set_res == ERROR_SUCCESS {
                        tracing::info!(
                            "[Startup] Configured Windows Run registry (mode={mode})"
                        );
                        Ok(())
                    } else {
                        Err(format!(
                            "Failed to write Windows Run registry value (code={})",
                            set_res.0
                        ))
                    }
                }
                other => Err(format!("Unsupported startup mode: {other}")),
            };

            let _ = RegCloseKey(hkey);
            result
        }
    }

    pub fn set_global_hotkeys_enabled(app: &AppHandle, enabled: bool) -> Result<(), String> {
        let mut guard = HOTKEY_STOP_FLAG
            .lock()
            .map_err(|e| format!("Hotkey state lock poisoned: {e}"))?;

        if !enabled {
            if let Some(flag) = guard.take() {
                flag.store(true, Ordering::SeqCst);
                tracing::info!("[Hotkeys] Signaled global OS hotkey listener thread to stop");
            }
            return Ok(());
        }

        if guard.is_some() {
            return Ok(());
        }

        let stop_flag = Arc::new(AtomicBool::new(false));
        let thread_flag = Arc::clone(&stop_flag);
        let app_handle = app.clone();

        std::thread::Builder::new()
            .name("aether-global-hotkeys".to_string())
            .spawn(move || unsafe {
                let mods = MOD_CONTROL | MOD_ALT | MOD_NOREPEAT;
                let reg_play = RegisterHotKey(None, HK_PLAY_PAUSE, mods, VK_SPACE.0 as u32);
                let reg_next = RegisterHotKey(None, HK_NEXT, mods, VK_RIGHT.0 as u32);
                let reg_prev = RegisterHotKey(None, HK_PREV, mods, VK_LEFT.0 as u32);

                if reg_play.is_err() || reg_next.is_err() || reg_prev.is_err() {
                    tracing::warn!(
                        "[Hotkeys] Partial registration: play={:?} next={:?} prev={:?}",
                        reg_play,
                        reg_next,
                        reg_prev
                    );
                } else {
                    tracing::info!(
                        "[Hotkeys] Registered global OS hotkeys (Ctrl+Alt+Space / Right / Left)"
                    );
                }

                let mut msg = MSG::default();
                while !thread_flag.load(Ordering::Relaxed) {
                    while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                        if msg.message == WM_HOTKEY {
                            match msg.wParam.0 as i32 {
                                HK_PLAY_PAUSE => {
                                    let _ = app_handle.emit("aether://media-toggle", ());
                                }
                                HK_NEXT => {
                                    let _ = app_handle.emit("aether://media-next", ());
                                }
                                HK_PREV => {
                                    let _ = app_handle.emit("aether://media-prev", ());
                                }
                                _ => {}
                            }
                        }
                    }
                    std::thread::sleep(Duration::from_millis(25));
                }

                let _ = UnregisterHotKey(None, HK_PLAY_PAUSE);
                let _ = UnregisterHotKey(None, HK_NEXT);
                let _ = UnregisterHotKey(None, HK_PREV);
                tracing::info!("[Hotkeys] Unregistered global OS hotkeys");
            })
            .map_err(|e| format!("Failed to spawn global hotkey thread: {e}"))?;

        *guard = Some(stop_flag);
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use tauri::AppHandle;

    pub fn set_launch_on_startup(_mode: &str) -> Result<(), String> {
        Ok(())
    }

    pub fn set_global_hotkeys_enabled(_app: &AppHandle, _enabled: bool) -> Result<(), String> {
        Ok(())
    }
}

pub fn set_launch_on_startup(mode: &str) -> Result<(), String> {
    imp::set_launch_on_startup(mode)
}

pub fn set_global_hotkeys_enabled(app: &AppHandle, enabled: bool) -> Result<(), String> {
    imp::set_global_hotkeys_enabled(app, enabled)
}

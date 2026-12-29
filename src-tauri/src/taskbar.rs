#[cfg(target_os = "windows")]
mod imp {
    use std::sync::atomic::{AtomicIsize, Ordering};
    use std::sync::OnceLock;

    use tauri::{AppHandle, Emitter, Manager};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
        DIB_RGB_COLORS, HBITMAP,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_ENABLED, THB_FLAGS,
        THB_ICON, THB_TOOLTIP, THBN_CLICKED, THUMBBUTTON, THUMBBUTTONMASK,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateIconIndirect, RegisterWindowMessageW, HICON, ICONINFO, WM_COMMAND,
    };

    const BTN_PREV: u32 = 1001;
    const BTN_PLAY_PAUSE: u32 = 1002;
    const BTN_NEXT: u32 = 1003;
    const SUBCLASS_ID: usize = 0xAE74_0001;

    struct TaskbarIcons {
        prev: HICON,
        play: HICON,
        pause: HICON,
        next: HICON,
    }
    unsafe impl Send for TaskbarIcons {}
    unsafe impl Sync for TaskbarIcons {}

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    static ICONS: OnceLock<TaskbarIcons> = OnceLock::new();
    static MAIN_HWND: AtomicIsize = AtomicIsize::new(0);
    static TASKBAR_CREATED_MSG: std::sync::atomic::AtomicU32 =
        std::sync::atomic::AtomicU32::new(0);

    fn create_rgba_icon(size: i32, draw: impl Fn(i32, i32) -> bool) -> HICON {
        unsafe {
            let mut bmi = BITMAPINFO::default();
            bmi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bmi.bmiHeader.biWidth = size;
            bmi.bmiHeader.biHeight = -size; // top-down
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 32;
            bmi.bmiHeader.biCompression = BI_RGB.0;

            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let color_bmp: HBITMAP = match CreateDIBSection(
                None,
                &bmi,
                DIB_RGB_COLORS,
                &mut bits,
                None,
                0,
            ) {
                Ok(b) => b,
                Err(_) => return HICON::default(),
            };

            if !bits.is_null() {
                let slice =
                    std::slice::from_raw_parts_mut(bits as *mut u32, (size * size) as usize);
                for y in 0..size {
                    for x in 0..size {
                        // BGRA premultiplied white (0xFFFFFFFF) or transparent (0x00000000)
                        slice[(y * size + x) as usize] =
                            if draw(x, y) { 0xFFFFFFFF } else { 0x00000000 };
                    }
                }
            }

            let mask_bytes = vec![0u8; ((size * size) / 8) as usize];
            let mask_bmp = CreateBitmap(size, size, 1, 1, Some(mask_bytes.as_ptr() as *const _));

            let icon_info = ICONINFO {
                fIcon: true.into(),
                xHotspot: 0,
                yHotspot: 0,
                hbmMask: mask_bmp,
                hbmColor: color_bmp,
            };

            let hicon = CreateIconIndirect(&icon_info).unwrap_or_default();
            let _ = DeleteObject(color_bmp);
            let _ = DeleteObject(mask_bmp);
            hicon
        }
    }

    fn build_icons() -> TaskbarIcons {
        // 16x16 crisp white glyphs
        let prev = create_rgba_icon(16, |x, y| {
            // Left bar (x in 2..=3, y in 3..=12)
            let bar = (2..=3).contains(&x) && (3..=12).contains(&y);
            // Left-pointing triangle (x in 5..=13)
            let dy = (y - 7).abs().min((y - 8).abs());
            let tri = (5..=13).contains(&x) && dy <= (x - 5) / 2;
            bar || tri
        });

        let play = create_rgba_icon(16, |x, y| {
            // Right-pointing triangle (x in 4..=13)
            let dy = (y - 7).abs().min((y - 8).abs());
            (4..=13).contains(&x) && dy <= (13 - x) / 2
        });

        let pause = create_rgba_icon(16, |x, y| {
            let y_ok = (3..=12).contains(&y);
            y_ok && ((3..=5).contains(&x) || (10..=12).contains(&x))
        });

        let next = create_rgba_icon(16, |x, y| {
            // Right bar (x in 12..=13, y in 3..=12)
            let bar = (12..=13).contains(&x) && (3..=12).contains(&y);
            // Right-pointing triangle (x in 2..=10)
            let dy = (y - 7).abs().min((y - 8).abs());
            let tri = (2..=10).contains(&x) && dy <= (10 - x) / 2;
            bar || tri
        });

        TaskbarIcons {
            prev,
            play,
            pause,
            next,
        }
    }

    fn make_tooltip(text: &str) -> [u16; 260] {
        let mut buf = [0u16; 260];
        for (i, ch) in text.encode_utf16().take(259).enumerate() {
            buf[i] = ch;
        }
        buf
    }

    fn build_buttons(is_playing: bool) -> [THUMBBUTTON; 3] {
        let icons = ICONS.get_or_init(build_icons);
        let mask: THUMBBUTTONMASK = THB_ICON | THB_TOOLTIP | THB_FLAGS;

        [
            THUMBBUTTON {
                dwMask: mask,
                iId: BTN_PREV,
                iBitmap: 0,
                hIcon: icons.prev,
                szTip: make_tooltip("Previous"),
                dwFlags: THBF_ENABLED,
            },
            THUMBBUTTON {
                dwMask: mask,
                iId: BTN_PLAY_PAUSE,
                iBitmap: 0,
                hIcon: if is_playing { icons.pause } else { icons.play },
                szTip: make_tooltip(if is_playing { "Pause" } else { "Play" }),
                dwFlags: THBF_ENABLED,
            },
            THUMBBUTTON {
                dwMask: mask,
                iId: BTN_NEXT,
                iBitmap: 0,
                hIcon: icons.next,
                szTip: make_tooltip("Next"),
                dwFlags: THBF_ENABLED,
            },
        ]
    }

    fn add_thumb_buttons(hwnd: HWND, is_playing: bool) {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let Ok(taskbar): Result<ITaskbarList3, _> =
                CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)
            else {
                tracing::warn!("[Taskbar] Failed to create ITaskbarList3");
                return;
            };
            if taskbar.HrInit().is_err() {
                return;
            }
            let buttons = build_buttons(is_playing);
            if let Err(e) = taskbar.ThumbBarAddButtons(hwnd, &buttons) {
                tracing::warn!("[Taskbar] ThumbBarAddButtons failed: {e}");
            } else {
                tracing::info!("[Taskbar] Windows Taskbar Thumbnail Toolbar initialized (Prev / Play-Pause / Next)");
            }
        }
    }

    unsafe extern "system" fn subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uidsubclass: usize,
        _dwrefdata: usize,
    ) -> LRESULT {
        let created_msg = TASKBAR_CREATED_MSG.load(Ordering::Relaxed);
        if created_msg != 0 && msg == created_msg {
            add_thumb_buttons(hwnd, false);
        } else if msg == WM_COMMAND {
            let hiword = ((wparam.0 >> 16) & 0xFFFF) as u32;
            let loword = (wparam.0 & 0xFFFF) as u32;
            if hiword == THBN_CLICKED {
                if let Some(app) = APP_HANDLE.get() {
                    match loword {
                        BTN_PREV => {
                            let _ = app.emit("aether://media-prev", ());
                        }
                        BTN_PLAY_PAUSE => {
                            let _ = app.emit("aether://media-toggle", ());
                        }
                        BTN_NEXT => {
                            let _ = app.emit("aether://media-next", ());
                        }
                        _ => {}
                    }
                }
                return LRESULT(0);
            }
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    pub fn init_taskbar_controls(app: &AppHandle) {
        let _ = APP_HANDLE.set(app.clone());
        let Some(win) = app.get_webview_window("main") else {
            return;
        };
        let Ok(hwnd_raw) = win.hwnd() else {
            return;
        };
        let raw = hwnd_raw.0 as isize;
        MAIN_HWND.store(raw, Ordering::Relaxed);

        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || unsafe {
            let _ = &app_clone;
            let hwnd = HWND(raw as *mut core::ffi::c_void);
            let name: Vec<u16> = "TaskbarButtonCreated\0".encode_utf16().collect();
            let msg_id = RegisterWindowMessageW(windows::core::PCWSTR(name.as_ptr()));
            TASKBAR_CREATED_MSG.store(msg_id, Ordering::Relaxed);

            let _ = SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0);
            add_thumb_buttons(hwnd, false);
        });
    }

    pub fn set_taskbar_playing(app: &AppHandle, is_playing: bool) {
        let raw = MAIN_HWND.load(Ordering::Relaxed);
        if raw == 0 {
            return;
        }
        let _ = app.run_on_main_thread(move || unsafe {
            let hwnd = HWND(raw as *mut core::ffi::c_void);
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let Ok(taskbar): Result<ITaskbarList3, _> =
                CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)
            else {
                return;
            };
            if taskbar.HrInit().is_err() {
                return;
            }
            let buttons = build_buttons(is_playing);
            let _ = taskbar.ThumbBarUpdateButtons(hwnd, &buttons);
        });
    }
}

#[cfg(not(target_os = "windows"))]
mod imp {
    use tauri::AppHandle;
    pub fn init_taskbar_controls(_app: &AppHandle) {}
    pub fn set_taskbar_playing(_app: &AppHandle, _is_playing: bool) {}
}

pub use imp::{init_taskbar_controls, set_taskbar_playing};

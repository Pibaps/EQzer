#[cfg(target_os = "windows")]
use std::collections::HashMap;

/// Queries Windows Core Audio COM (`IMMDeviceEnumerator`) for the default render endpoint ID
/// and active render endpoints' mix format sample rates (e.g., 44100, 48000, 96000 Hz).
#[cfg(target_os = "windows")]
pub fn query_core_audio_info() -> (Option<String>, HashMap<String, u32>) {
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IAudioClient, IMMDeviceEnumerator, MMDeviceEnumerator,
        DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
        COINIT_MULTITHREADED,
    };

    let mut rates = HashMap::new();
    let mut default_id: Option<String> = None;

    unsafe {
        let hr = CoInitializeEx(None, COINIT_MULTITHREADED);
        let should_uninit = hr.is_ok();

        if let Ok(enumerator) =
            CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
        {
            if let Ok(def_dev) = enumerator.GetDefaultAudioEndpoint(eRender, eConsole) {
                if let Ok(id_pwstr) = def_dev.GetId() {
                    if let Ok(s) = id_pwstr.to_string() {
                        default_id = Some(s);
                    }
                    CoTaskMemFree(Some(id_pwstr.0 as *const _));
                }
            }

            if let Ok(collection) = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) {
                if let Ok(count) = collection.GetCount() {
                    for i in 0..count {
                        if let Ok(dev) = collection.Item(i) {
                            let id_str = dev.GetId().ok().and_then(|pwstr| {
                                let res = pwstr.to_string().ok();
                                CoTaskMemFree(Some(pwstr.0 as *const _));
                                res
                            });
                            if let (Some(id), Ok(client)) =
                                (id_str, dev.Activate::<IAudioClient>(CLSCTX_ALL, None))
                            {
                                if let Ok(mix_ptr) = client.GetMixFormat() {
                                    if !mix_ptr.is_null() {
                                        let sr = (*mix_ptr).nSamplesPerSec;
                                        rates.insert(id, sr);
                                        CoTaskMemFree(Some(mix_ptr as *const _));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        if should_uninit {
            CoUninitialize();
        }
    }

    (default_id, rates)
}

/// Returns the executable basename (e.g., `cs2.exe`) of the current Windows foreground window
/// for per-game / per-application Auto-Switch.
#[cfg(target_os = "windows")]
pub fn get_foreground_process_name() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }
        let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return None;
        };
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_WIN32,
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if !ok || len == 0 {
            return None;
        }
        let full_path = String::from_utf16_lossy(&buf[..len as usize]);
        std::path::Path::new(&full_path)
            .file_name()
            .and_then(|n| n.to_str())
            .map(|s| s.to_string())
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_foreground_process_name() -> Option<String> {
    None
}

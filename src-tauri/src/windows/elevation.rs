use std::path::Path;

use crate::error::AppError;

/// Checks whether the current process is already running with elevated Administrator privileges
/// via Win32 `GetTokenInformation(TokenElevation)`.
#[cfg(target_os = "windows")]
pub fn is_process_elevated() -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    unsafe {
        let mut token = windows::Win32::Foundation::HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut ret_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut _ as *mut _),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

/// Grants modify permission ONLY to the current user's SID (never `*S-1-5-11` Authenticated Users)
/// on the Equalizer APO config folder and `config.txt` / `eqzer.txt` using native Win32
/// `SetEntriesInAclW` + `SetNamedSecurityInfoW`. Zero PowerShell, zero argument interpolation.
#[cfg(target_os = "windows")]
pub fn apply_user_acl_native(config_dir: &Path) -> Result<(), AppError> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, LocalFree, HLOCAL};
    use windows::Win32::Security::Authorization::{
        GetNamedSecurityInfoW, SetEntriesInAclW, SetNamedSecurityInfoW, EXPLICIT_ACCESS_W,
        GRANT_ACCESS, SE_FILE_OBJECT, TRUSTEE_IS_SID, TRUSTEE_IS_USER, TRUSTEE_W,
    };
    use windows::Win32::Security::{
        GetTokenInformation, TokenUser, ACL, CONTAINER_INHERIT_ACE, DACL_SECURITY_INFORMATION,
        OBJECT_INHERIT_ACE, PSECURITY_DESCRIPTOR, TOKEN_QUERY, TOKEN_USER,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    let canonical = config_dir.canonicalize().map_err(AppError::from)?;

    unsafe {
        let mut token = windows::Win32::Foundation::HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)
            .map_err(|e| AppError::ElevationFailed(format!("OpenProcessToken failed: {e}")))?;

        let mut needed: u32 = 0;
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut needed);
        let mut buf = vec![0u8; needed.max(64) as usize];
        let res = GetTokenInformation(
            token,
            TokenUser,
            Some(buf.as_mut_ptr() as *mut _),
            buf.len() as u32,
            &mut needed,
        );
        let _ = CloseHandle(token);
        res.map_err(|e| AppError::ElevationFailed(format!("GetTokenInformation failed: {e}")))?;

        let token_user = &*(buf.as_ptr() as *const TOKEN_USER);
        let user_sid = token_user.User.Sid;

        let targets = [
            canonical.clone(),
            canonical.join("config.txt"),
            canonical.join("eqzer.txt"),
        ];

        for target in targets {
            if !target.exists() {
                continue;
            }
            let wide: Vec<u16> = target
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();

            let mut old_dacl: *mut ACL = std::ptr::null_mut();
            let mut sd = PSECURITY_DESCRIPTOR::default();
            let get_err = GetNamedSecurityInfoW(
                PCWSTR(wide.as_ptr()),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                None,
                None,
                Some(&mut old_dacl),
                None,
                &mut sd,
            );
            if get_err.0 != 0 {
                return Err(AppError::ElevationFailed(format!(
                    "GetNamedSecurityInfoW failed on {}: code {}",
                    target.display(),
                    get_err.0
                )));
            }

            let ea = EXPLICIT_ACCESS_W {
                // FILE_GENERIC_READ | FILE_GENERIC_WRITE | FILE_GENERIC_EXECUTE | DELETE (Modify)
                grfAccessPermissions: 0x0013_01BF,
                grfAccessMode: GRANT_ACCESS,
                grfInheritance: OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE,
                Trustee: TRUSTEE_W {
                    pMultipleTrustee: std::ptr::null_mut(),
                    MultipleTrusteeOperation: Default::default(),
                    TrusteeForm: TRUSTEE_IS_SID,
                    TrusteeType: TRUSTEE_IS_USER,
                    ptstrName: windows::core::PWSTR(user_sid.0 as *mut u16),
                },
            };

            let mut new_dacl: *mut ACL = std::ptr::null_mut();
            let acl_err = SetEntriesInAclW(Some(&[ea]), Some(old_dacl), &mut new_dacl);
            if acl_err.0 != 0 {
                let _ = LocalFree(HLOCAL(sd.0));
                return Err(AppError::ElevationFailed(format!(
                    "SetEntriesInAclW failed: code {}",
                    acl_err.0
                )));
            }

            let set_err = SetNamedSecurityInfoW(
                PCWSTR(wide.as_ptr()),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION,
                None,
                None,
                Some(new_dacl),
                None,
            );

            let _ = LocalFree(HLOCAL(new_dacl as *mut _));
            let _ = LocalFree(HLOCAL(sd.0));

            if set_err.0 != 0 {
                return Err(AppError::ElevationFailed(format!(
                    "SetNamedSecurityInfoW failed on {}: code {}",
                    target.display(),
                    set_err.0
                )));
            }
        }
    }

    Ok(())
}

/// Restarts `AudioEndpointBuilder` and `Audiosrv` using native Win32 Service Control Manager
/// (`OpenSCManagerW` / `ControlService` / `StartServiceW`) with `SERVICE_RUNNING` polling.
/// Zero PowerShell spawns.
#[cfg(target_os = "windows")]
pub fn restart_audio_services_native() -> Result<(), AppError> {
    use std::thread;
    use std::time::{Duration, Instant};
    use windows::core::w;
    use windows::Win32::System::Services::{
        CloseServiceHandle, ControlService, OpenSCManagerW, OpenServiceW, QueryServiceStatus,
        StartServiceW, SC_MANAGER_CONNECT, SERVICE_CONTROL_STOP, SERVICE_QUERY_STATUS,
        SERVICE_RUNNING, SERVICE_START, SERVICE_STATUS, SERVICE_STOP, SERVICE_STOPPED,
    };

    unsafe {
        let scm = OpenSCManagerW(None, None, SC_MANAGER_CONNECT)
            .map_err(|e| AppError::ElevationFailed(format!("OpenSCManagerW failed: {e}")))?;

        let access = SERVICE_STOP | SERVICE_START | SERVICE_QUERY_STATUS;
        let stop_and_start = |svc_name: windows::core::PCWSTR| -> Result<(), AppError> {
            let svc = OpenServiceW(scm, svc_name, access)
                .map_err(|e| AppError::ElevationFailed(format!("OpenServiceW failed: {e}")))?;

            let mut status = SERVICE_STATUS::default();
            let _ = ControlService(svc, SERVICE_CONTROL_STOP, &mut status);

            let deadline = Instant::now() + Duration::from_secs(10);
            while Instant::now() < deadline {
                if QueryServiceStatus(svc, &mut status).is_ok()
                    && status.dwCurrentState == SERVICE_STOPPED
                {
                    break;
                }
                thread::sleep(Duration::from_millis(150));
            }

            let _ = StartServiceW(svc, None);
            let start_deadline = Instant::now() + Duration::from_secs(12);
            let mut running = false;
            while Instant::now() < start_deadline {
                if QueryServiceStatus(svc, &mut status).is_ok()
                    && status.dwCurrentState == SERVICE_RUNNING
                {
                    running = true;
                    break;
                }
                thread::sleep(Duration::from_millis(150));
            }

            let _ = CloseServiceHandle(svc);
            if !running {
                return Err(AppError::ElevationFailed(
                    "Windows Audio service did not return to Running state in time.".to_string(),
                ));
            }
            Ok(())
        };

        let res1 = stop_and_start(w!("Audiosrv"));
        let res2 = stop_and_start(w!("AudioEndpointBuilder"));
        // Ensure Audiosrv is started after AudioEndpointBuilder
        let res3 = stop_and_start(w!("Audiosrv"));
        let _ = CloseServiceHandle(scm);

        res1.and(res2).and(res3)
    }
}

/// Invokes the current EQzer executable with `ShellExecuteExW("runas")` and `--elevated-helper`
/// arguments, waiting for completion without spawning PowerShell.
#[cfg(target_os = "windows")]
pub fn run_elevated_self(args: &str) -> Result<(), AppError> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let exe = std::env::current_exe().map_err(AppError::from)?;
    let exe_wide: Vec<u16> = exe
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let params_wide: Vec<u16> = args.encode_utf16().chain(std::iter::once(0)).collect();

    unsafe {
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS,
            lpVerb: w!("runas"),
            lpFile: PCWSTR(exe_wide.as_ptr()),
            lpParameters: PCWSTR(params_wide.as_ptr()),
            nShow: SW_HIDE.0,
            ..Default::default()
        };

        ShellExecuteExW(&mut info).map_err(|e| {
            AppError::ElevationFailed(format!(
                "Administrator elevation was cancelled or failed: {e}"
            ))
        })?;

        if !info.hProcess.is_invalid() {
            WaitForSingleObject(info.hProcess, INFINITE);
            let mut exit_code: u32 = 1;
            let _ = GetExitCodeProcess(info.hProcess, &mut exit_code);
            let _ = CloseHandle(info.hProcess);
            if exit_code != 0 {
                return Err(AppError::ElevationFailed(format!(
                    "Elevated helper exited with code {exit_code}."
                )));
            }
        }
    }

    Ok(())
}

/// Entrypoint for `--elevated-helper` invocations on Windows. Returns `Some(exit_code)` if handled.
pub fn maybe_run_elevated_helper() -> Option<i32> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) != Some("--elevated-helper") {
        return None;
    }

    #[cfg(target_os = "windows")]
    {
        let action = args.get(2).map(|s| s.as_str()).unwrap_or("");
        let result = match action {
            "fix-permissions" => {
                if let Some(dir) = args.get(3) {
                    apply_user_acl_native(Path::new(dir))
                } else {
                    Err(AppError::InvalidConfig(
                        "Missing config directory".to_string(),
                    ))
                }
            }
            "restart-audio" => restart_audio_services_native(),
            _ => Err(AppError::InvalidConfig(format!(
                "Unknown helper action: {action}"
            ))),
        };
        return Some(if result.is_ok() { 0 } else { 1 });
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = Path::new("");
        Some(1)
    }
}

pub fn fix_permissions_for_dir(config_dir: &Path) -> Result<String, AppError> {
    #[cfg(target_os = "windows")]
    {
        let canonical = config_dir.canonicalize().map_err(AppError::from)?;
        if is_process_elevated() {
            apply_user_acl_native(&canonical)?;
        } else {
            let dir_str = canonical.to_string_lossy();
            let params = format!("--elevated-helper fix-permissions \"{dir_str}\"");
            run_elevated_self(&params)?;
        }
        Ok("Folder permissions updated for your user account.".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = config_dir;
        Err(AppError::UnsupportedOs(
            "Permission repair is only supported on Windows 11.".to_string(),
        ))
    }
}

pub fn restart_windows_audio() -> Result<String, AppError> {
    #[cfg(target_os = "windows")]
    {
        if is_process_elevated() {
            restart_audio_services_native()?;
        } else {
            run_elevated_self("--elevated-helper restart-audio")?;
        }
        Ok("Windows Audio services restarted and verified Running.".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err(AppError::UnsupportedOs(
            "Restarting Windows Audio services is only supported on Windows 11.".to_string(),
        ))
    }
}

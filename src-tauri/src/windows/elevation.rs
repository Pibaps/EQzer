use std::path::Path;

use crate::error::AppError;

/// Strictly validates a Windows user SID string (`S-1-5-21-<d1>-<d2>-<d3>-<rid>` or Azure AD
/// `S-1-12-1-...`). Explicitly rejects well-known broad group SIDs such as Everyone (`S-1-1-0`),
/// Authenticated Users (`S-1-5-11`), Users (`S-1-5-32-545`), and any non-numeric characters.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
pub fn validate_user_sid_str(raw: &str) -> Result<&str, AppError> {
    let trimmed = raw.trim();
    if trimmed.len() < 12 || trimmed.len() > 128 {
        return Err(AppError::InvalidConfig(
            "Invalid Windows user SID length.".to_string(),
        ));
    }
    let parts: Vec<&str> = trimmed.split('-').collect();
    // Standard local/domain user SID: S-1-5-21-<3 domain ints>-<RID> (>= 8 segments)
    // Microsoft Entra / Azure AD user SID: S-1-12-1-<4 ints> (8 segments)
    let is_valid_prefix = (parts.len() >= 8
        && parts[0] == "S"
        && parts[1] == "1"
        && parts[2] == "5"
        && parts[3] == "21")
        || (parts.len() == 8
            && parts[0] == "S"
            && parts[1] == "1"
            && parts[2] == "12"
            && parts[3] == "1");
    if !is_valid_prefix {
        return Err(AppError::InvalidConfig(
            "SID is not a specific local, domain, or Entra user SID.".to_string(),
        ));
    }
    for sub in &parts[4..] {
        if sub.is_empty() || !sub.chars().all(|c| c.is_ascii_digit()) || sub.parse::<u32>().is_err()
        {
            return Err(AppError::InvalidConfig(
                "Malformed numeric subauthority in SID.".to_string(),
            ));
        }
    }
    Ok(trimmed)
}

#[cfg(target_os = "windows")]
const ELEVATED_HELPER_TIMEOUT_MS: u32 = 45_000;

/// Strips Windows extended UNC verbatim prefix (`\\?\`) so Win32 security APIs receive a clean path.
#[cfg(target_os = "windows")]
fn strip_verbatim_prefix(path: &Path) -> std::path::PathBuf {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        std::path::PathBuf::from(stripped)
    } else {
        path.to_path_buf()
    }
}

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

/// Resolves the current process user's SID string (e.g. `S-1-5-21-...`) before UAC elevation
/// so Over-The-Shoulder (OTS) elevation grants permissions to the actual calling user.
#[cfg(target_os = "windows")]
fn get_current_user_sid_string() -> Result<String, AppError> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, LocalFree, HLOCAL};
    use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
    use windows::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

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
        let mut sid_pwstr = PWSTR::null();
        ConvertSidToStringSidW(token_user.User.Sid, &mut sid_pwstr).map_err(|e| {
            AppError::ElevationFailed(format!("ConvertSidToStringSidW failed: {e}"))
        })?;

        let sid_str = sid_pwstr.to_string().map_err(|e| {
            let _ = LocalFree(HLOCAL(sid_pwstr.0 as *mut _));
            AppError::ElevationFailed(format!("Invalid UTF-16 SID string: {e}"))
        })?;
        let _ = LocalFree(HLOCAL(sid_pwstr.0 as *mut _));

        validate_user_sid_str(&sid_str)?;
        Ok(sid_str)
    }
}

/// Rejects symlinks and NTFS reparse points/junctions before touching DACLs (anti-TOCTOU).
#[cfg(target_os = "windows")]
fn reject_reparse_point(path: &Path) -> Result<(), AppError> {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;

    let meta = std::fs::symlink_metadata(path).map_err(AppError::from)?;
    if meta.file_type().is_symlink() || (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0
    {
        return Err(AppError::PermissionDenied(format!(
            "Refusing to modify ACL on symlink/reparse point: {}",
            path.display()
        )));
    }
    Ok(())
}

/// Grants Modify permission ONLY to the validated user SID (never `*S-1-5-11` Authenticated Users)
/// on the trusted Equalizer APO config folder and `config.txt` / `eqzer.txt` using native Win32
/// `SetEntriesInAclW` + `SetNamedSecurityInfoW`. Zero PowerShell, zero arbitrary path arguments.
#[cfg(target_os = "windows")]
pub fn apply_user_acl_native(
    config_dir: &Path,
    target_sid_str: Option<&str>,
) -> Result<(), AppError> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Authorization::{
        ConvertStringSidToSidW, GetNamedSecurityInfoW, SetEntriesInAclW, SetNamedSecurityInfoW,
        EXPLICIT_ACCESS_W, GRANT_ACCESS, SE_FILE_OBJECT, TRUSTEE_IS_SID, TRUSTEE_IS_USER,
        TRUSTEE_W,
    };
    use windows::Win32::Security::{
        ACE_FLAGS, ACL, CONTAINER_INHERIT_ACE, DACL_SECURITY_INFORMATION, OBJECT_INHERIT_ACE,
        PSECURITY_DESCRIPTOR, PSID,
    };

    let sid_owned = match target_sid_str {
        Some(raw) => validate_user_sid_str(raw)?.to_string(),
        None => get_current_user_sid_string()?,
    };

    reject_reparse_point(config_dir)?;
    let canonical = strip_verbatim_prefix(&config_dir.canonicalize().map_err(AppError::from)?);
    reject_reparse_point(&canonical)?;

    let sid_wide: Vec<u16> = sid_owned.encode_utf16().chain(std::iter::once(0)).collect();

    unsafe {
        let mut user_sid = PSID::default();
        ConvertStringSidToSidW(PCWSTR(sid_wide.as_ptr()), &mut user_sid).map_err(|e| {
            AppError::ElevationFailed(format!("ConvertStringSidToSidW failed: {e}"))
        })?;

        let targets = [
            (canonical.clone(), true),
            (canonical.join("config.txt"), false),
            (canonical.join("eqzer.txt"), false),
        ];

        let mut outcome: Result<(), AppError> = Ok(());

        for (target, is_dir) in targets {
            if !target.exists() {
                continue;
            }
            if let Err(e) = reject_reparse_point(&target) {
                outcome = Err(e);
                break;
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
                outcome = Err(AppError::ElevationFailed(format!(
                    "GetNamedSecurityInfoW failed on {}: code {}",
                    target.display(),
                    get_err.0
                )));
                break;
            }

            let ea = EXPLICIT_ACCESS_W {
                // FILE_GENERIC_READ | FILE_GENERIC_WRITE | FILE_GENERIC_EXECUTE | DELETE (Modify)
                grfAccessPermissions: 0x0013_01BF,
                grfAccessMode: GRANT_ACCESS,
                grfInheritance: if is_dir {
                    OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE
                } else {
                    ACE_FLAGS(0)
                },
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
                outcome = Err(AppError::ElevationFailed(format!(
                    "SetEntriesInAclW failed: code {}",
                    acl_err.0
                )));
                break;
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
                outcome = Err(AppError::ElevationFailed(format!(
                    "SetNamedSecurityInfoW failed on {}: code {}",
                    target.display(),
                    set_err.0
                )));
                break;
            }
        }

        let _ = LocalFree(HLOCAL(user_sid.0));
        outcome
    }
}

/// Restarts `Audiosrv` and `AudioEndpointBuilder` in strict Windows dependency order using native
/// Win32 Service Control Manager:
/// 1. Stop `Audiosrv` (dependent service first)
/// 2. Stop `AudioEndpointBuilder`
/// 3. Start `AudioEndpointBuilder` (dependency first)
/// 4. Start `Audiosrv`
/// Zero PowerShell spawns.
#[cfg(target_os = "windows")]
pub fn restart_audio_services_native() -> Result<(), AppError> {
    use std::thread;
    use std::time::{Duration, Instant};
    use windows::core::{w, PCWSTR};
    use windows::Win32::System::Services::{
        CloseServiceHandle, ControlService, OpenSCManagerW, OpenServiceW, QueryServiceStatus,
        StartServiceW, SC_HANDLE, SC_MANAGER_CONNECT, SERVICE_CONTROL_STOP, SERVICE_QUERY_STATUS,
        SERVICE_RUNNING, SERVICE_START, SERVICE_STATUS, SERVICE_STOP, SERVICE_STOPPED,
    };

    unsafe fn stop_service(scm: SC_HANDLE, svc_name: PCWSTR, label: &str) -> Result<(), AppError> {
        let svc = OpenServiceW(scm, svc_name, SERVICE_STOP | SERVICE_QUERY_STATUS)
            .map_err(|e| AppError::ElevationFailed(format!("OpenServiceW({label}) failed: {e}")))?;

        let mut status = SERVICE_STATUS::default();
        if QueryServiceStatus(svc, &mut status).is_ok() && status.dwCurrentState == SERVICE_STOPPED
        {
            let _ = CloseServiceHandle(svc);
            return Ok(());
        }

        let _ = ControlService(svc, SERVICE_CONTROL_STOP, &mut status);
        let deadline = Instant::now() + Duration::from_secs(12);
        let mut stopped = false;
        while Instant::now() < deadline {
            if QueryServiceStatus(svc, &mut status).is_ok()
                && status.dwCurrentState == SERVICE_STOPPED
            {
                stopped = true;
                break;
            }
            thread::sleep(Duration::from_millis(150));
        }
        let _ = CloseServiceHandle(svc);
        if !stopped {
            return Err(AppError::ElevationFailed(format!(
                "{label} did not stop within timeout."
            )));
        }
        Ok(())
    }

    unsafe fn start_service(scm: SC_HANDLE, svc_name: PCWSTR, label: &str) -> Result<(), AppError> {
        let svc = OpenServiceW(scm, svc_name, SERVICE_START | SERVICE_QUERY_STATUS)
            .map_err(|e| AppError::ElevationFailed(format!("OpenServiceW({label}) failed: {e}")))?;

        let mut status = SERVICE_STATUS::default();
        let _ = StartServiceW(svc, None);
        let deadline = Instant::now() + Duration::from_secs(15);
        let mut running = false;
        while Instant::now() < deadline {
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
            return Err(AppError::ElevationFailed(format!(
                "{label} did not return to Running state in time."
            )));
        }
        Ok(())
    }

    unsafe {
        let scm = OpenSCManagerW(None, None, SC_MANAGER_CONNECT)
            .map_err(|e| AppError::ElevationFailed(format!("OpenSCManagerW failed: {e}")))?;

        // Always attempt to restart both services even if stop had a transient issue
        let stop_res = stop_service(scm, w!("Audiosrv"), "Audiosrv")
            .and_then(|_| stop_service(scm, w!("AudioEndpointBuilder"), "AudioEndpointBuilder"));
        let start_builder = start_service(scm, w!("AudioEndpointBuilder"), "AudioEndpointBuilder");
        let start_audio = start_service(scm, w!("Audiosrv"), "Audiosrv");
        let _ = CloseServiceHandle(scm);

        start_builder?;
        start_audio?;
        stop_res
    }
}

/// Invokes the current EQzer executable with `ShellExecuteExW("runas")` and `--elevated-helper`
/// arguments, waiting up to 45 seconds for completion without spawning PowerShell.
#[cfg(target_os = "windows")]
pub fn run_elevated_self(args: &str) -> Result<(), AppError> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0, WAIT_TIMEOUT};
    use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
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
            let wait_res = WaitForSingleObject(info.hProcess, ELEVATED_HELPER_TIMEOUT_MS);
            if wait_res == WAIT_TIMEOUT {
                let _ = CloseHandle(info.hProcess);
                return Err(AppError::ElevationFailed(
                    "Elevated helper timed out after 45 seconds.".to_string(),
                ));
            }
            if wait_res != WAIT_OBJECT_0 {
                let _ = CloseHandle(info.hProcess);
                return Err(AppError::ElevationFailed(
                    "Failed waiting for elevated helper process.".to_string(),
                ));
            }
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
/// Security invariant: NEVER accepts an arbitrary directory path from CLI arguments; always
/// independently re-resolves Equalizer APO's config directory from the 64-bit HKLM registry.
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
                let target_sid = args.get(3).map(|s| s.as_str());
                match crate::windows::registry::find_apo_install_dir() {
                    Some(install_dir) => {
                        let cfg_dir = install_dir.join("config");
                        if cfg_dir.exists() {
                            apply_user_acl_native(&cfg_dir, target_sid)
                        } else {
                            Err(AppError::ApoNotInstalled(
                                "Equalizer APO config folder does not exist.".to_string(),
                            ))
                        }
                    }
                    None => Err(AppError::ApoNotInstalled(
                        "Equalizer APO installation not found in HKLM registry.".to_string(),
                    )),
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
        let caller_sid = get_current_user_sid_string()?;
        if is_process_elevated() {
            apply_user_acl_native(config_dir, Some(&caller_sid))?;
        } else {
            let params = format!("--elevated-helper fix-permissions {caller_sid}");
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_specific_user_sids_and_rejects_broad_groups() {
        assert!(validate_user_sid_str("S-1-5-21-3623811015-3361044348-30300820-1001").is_ok());
        assert!(
            validate_user_sid_str("S-1-12-1-1234567890-1234567890-1234567890-1234567890").is_ok()
        );

        // Reject broad well-known groups & arbitrary strings
        assert!(validate_user_sid_str("S-1-1-0").is_err()); // Everyone
        assert!(validate_user_sid_str("S-1-5-11").is_err()); // Authenticated Users
        assert!(validate_user_sid_str("S-1-5-32-545").is_err()); // BUILTIN\Users
        assert!(validate_user_sid_str("C:\\Windows\\System32").is_err());
        assert!(validate_user_sid_str("S-1-5-21-1-2-3-1001;whoami").is_err());
    }
}

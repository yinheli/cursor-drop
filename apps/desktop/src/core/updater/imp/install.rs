#[cfg(target_os = "macos")]
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[cfg(target_os = "macos")]
fn install_staged(
    temp_dir: &Path,
    archive: &Path,
    version: &str,
    log_path: &Path,
) -> Result<(), String> {
    let bundle =
        super::release::installed_bundle().ok_or_else(|| "not an app bundle".to_string())?;
    let mount = temp_dir.join("mount");
    fs::create_dir_all(&mount).map_err(|error| error.to_string())?;
    let attach = Command::new("/usr/bin/hdiutil")
        .args([
            "attach",
            "-nobrowse",
            "-readonly",
            "-noautoopen",
            "-mountpoint",
        ])
        .arg(&mount)
        .arg(archive)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|error| error.to_string())?;
    if !attach.success() {
        let _ = fs::remove_dir_all(&mount);
        return Err("hdiutil attach failed".to_string());
    }

    let staged_result = (|| -> Result<PathBuf, String> {
        let mut app_path: Option<PathBuf> = None;
        for entry in fs::read_dir(&mount).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            let path = entry.path();
            if path.extension().is_some_and(|ext| ext == "app")
                && path.is_dir()
                && (app_path.is_none() || entry.file_name() == "CursorDrop.app")
            {
                app_path = Some(path);
            }
        }
        let app_path = app_path.ok_or_else(|| "no .app in disk image".to_string())?;
        let parent = bundle
            .parent()
            .ok_or_else(|| "app bundle has no parent".to_string())?;
        let bundle_name = bundle
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("CursorDrop.app");
        let staged = parent.join(format!(".{bundle_name}.update-{}", std::process::id()));
        let _ = fs::remove_dir_all(&staged);
        let status = Command::new("/usr/bin/ditto")
            .arg(&app_path)
            .arg(&staged)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|error| error.to_string())?;
        if !status.success() || !staged.join("Contents/MacOS/cursordrop").is_file() {
            let _ = fs::remove_dir_all(&staged);
            return Err("could not stage app".to_string());
        }
        Ok(staged)
    })();

    let _ = Command::new("/usr/bin/hdiutil")
        .args(["detach", "-quiet"])
        .arg(&mount)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();

    let staged = staged_result?;
    let script = r#"cd / || exit 0
while kill -0 "$1" 2>/dev/null; do sleep 0.2; done
fail() {
  printf '%s\n%s\n' "$6" "$1" > "$5" 2>/dev/null || true
  if [ -e "$2.old.$$" ]; then /bin/mv "$2.old.$$" "$2" 2>/dev/null || true; fi
  /bin/rm -rf "$3" "$4"
  /usr/bin/open "$2" 2>/dev/null || true
  exit 0
}
if [ -e "$2" ]; then
  /bin/mv "$2" "$2.old.$$" 2>/dev/null || fail "could not move the current app aside"
fi
if /bin/mv "$3" "$2" 2>/dev/null; then
  /bin/rm -rf "$2.old.$$" "$4"
  /usr/bin/open "$2"
else
  fail "could not install the new app"
fi"#;
    let spawned = Command::new("/bin/sh")
        .arg("-c")
        .arg(script)
        .arg("cursordrop-updater")
        .arg(std::process::id().to_string())
        .arg(&bundle)
        .arg(&staged)
        .arg(temp_dir)
        .arg(log_path)
        .arg(version)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
    if spawned.is_err() {
        let _ = fs::remove_dir_all(&staged);
        return Err("could not launch update helper".to_string());
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn system_powershell() -> PathBuf {
    if let Some(root) = std::env::var_os("SystemRoot") {
        let candidate = PathBuf::from(root)
            .join("System32")
            .join("WindowsPowerShell")
            .join("v1.0")
            .join("powershell.exe");
        if candidate.is_file() {
            return candidate;
        }
    }
    PathBuf::from("powershell.exe")
}

#[cfg(target_os = "windows")]
fn install_staged(
    temp_dir: &Path,
    archive: &Path,
    version: &str,
    log_path: &Path,
    expected_hash: &str,
) -> Result<(), String> {
    use std::os::windows::process::CommandExt;

    use base64::Engine as _;

    let exe = super::release::installed_build().ok_or_else(|| "not installed".to_string())?;
    let script = r#"$ErrorActionPreference = 'Stop'
$parentId = [int]$env:CURSORDROP_UPDATE_PARENT
$msi = $env:CURSORDROP_UPDATE_MSI
$exe = $env:CURSORDROP_UPDATE_EXE
$dir = $env:CURSORDROP_UPDATE_DIR
$log = $env:CURSORDROP_UPDATE_LOG
$version = $env:CURSORDROP_UPDATE_VERSION
$expected = $env:CURSORDROP_UPDATE_SHA256
function Write-Failure([string]$message) {
  try {
if ($log) {
  Set-Content -LiteralPath $log -Value (@($version, $message) -join "`n") -Encoding UTF8
}
  } catch {}
}
function Find-CursorDropExe {
  $candidates = @($exe)
  $installed = Get-ItemProperty -LiteralPath 'HKCU:\Software\yinheli\CursorDrop' -ErrorAction SilentlyContinue
  if ($installed -and $installed.InstallDir) {
$candidates += (Join-Path $installed.InstallDir 'cursordrop.exe')
  }
  if ($env:ProgramFiles) {
$candidates += (Join-Path $env:ProgramFiles 'CursorDrop\cursordrop.exe')
  }
  foreach ($candidate in $candidates) {
if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
  return $candidate
}
  }
  return $null
}
try { Set-Location -LiteralPath $env:SystemRoot } catch {}
$exitCode = 0
try {
  Remove-Item -Path Env:CURSORDROP_UPDATE_* -ErrorAction SilentlyContinue
  while (Get-Process -Id $parentId -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 }
  if (-not (Test-Path -LiteralPath $msi -PathType Leaf)) { throw 'the update package is missing' }
  if ($expected) {
$actual = (Get-FileHash -LiteralPath $msi -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actual -ne $expected.ToLowerInvariant()) { throw 'the update package changed after verification' }
  }
  $before = $null
  if ($exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) {
$before = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
  }
  $msiArgs = '/i "' + $msi + '" /qn /norestart'
  $msiexec = Join-Path $env:SystemRoot 'System32\msiexec.exe'
  $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if ($admin) {
$p = Start-Process -FilePath $msiexec -ArgumentList $msiArgs -Wait -PassThru -WindowStyle Hidden
  } else {
$p = Start-Process -FilePath $msiexec -ArgumentList $msiArgs -Verb RunAs -Wait -PassThru
  }
  if (-not $p) { throw 'the installer did not start' }
  if ($p.ExitCode -ne 0) { throw ('the installer failed with exit code ' + $p.ExitCode) }
  $target = Find-CursorDropExe
  if (-not $target) { throw 'the installed application was not found' }
  if ($before -and $target -eq $exe -and (Test-Path -LiteralPath $exe -PathType Leaf)) {
$after = (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
if ($after -eq $before) { throw 'the installer did not replace the application' }
  }
  if ($log -and (Test-Path -LiteralPath $log)) {
Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue
  }
  Start-Process -FilePath $target
} catch {
  $exitCode = 1
  Write-Failure ($_.Exception.Message)
  $target = Find-CursorDropExe
  if ($target) {
try { Start-Process -FilePath $target } catch {}
  }
} finally {
  if ($dir -and (Test-Path -LiteralPath $dir)) {
Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
exit $exitCode"#;
    // -EncodedCommand (UTF-16LE Base64) avoids Windows command-line quoting of quotes/newlines.
    let script_bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let encoded = base64::engine::general_purpose::STANDARD.encode(script_bytes);
    Command::new(system_powershell())
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-EncodedCommand",
            &encoded,
        ])
        .env("CURSORDROP_UPDATE_PARENT", std::process::id().to_string())
        .env("CURSORDROP_UPDATE_MSI", archive)
        .env("CURSORDROP_UPDATE_EXE", exe)
        .env("CURSORDROP_UPDATE_DIR", temp_dir)
        .env("CURSORDROP_UPDATE_LOG", log_path)
        .env("CURSORDROP_UPDATE_VERSION", version)
        .env("CURSORDROP_UPDATE_SHA256", expected_hash)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000)
        .spawn()
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub(super) fn install(
    temp_dir: &Path,
    archive: &Path,
    version: &str,
    log_path: &Path,
    expected_hash: &str,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let _ = expected_hash;
        install_staged(temp_dir, archive, version, log_path)
    }
    #[cfg(target_os = "windows")]
    {
        install_staged(temp_dir, archive, version, log_path, expected_hash)
    }
}

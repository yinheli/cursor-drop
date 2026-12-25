use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

use sha2::{Digest, Sha256};

pub(super) const API_TIMEOUT_SECS: u32 = 15;
pub(super) const DOWNLOAD_TIMEOUT_SECS: u32 = 600;
pub(super) const MAX_API_BYTES: usize = 2 * 1024 * 1024;
pub(super) const MAX_CHECKSUM_BYTES: usize = 1024 * 1024;
pub(super) const MAX_DOWNLOAD_BYTES: u64 = 512 * 1024 * 1024;
const PROGRESS_POLL: Duration = Duration::from_millis(200);

pub(super) fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file.read(&mut buffer).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher.finalize();
    let mut output = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut output, "{byte:02x}");
    }
    Ok(output)
}

pub(super) fn curl_program() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        PathBuf::from("/usr/bin/curl")
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(root) = std::env::var_os("SystemRoot") {
            let candidate = PathBuf::from(root).join("System32").join("curl.exe");
            if candidate.is_file() {
                candidate
            } else {
                PathBuf::from("curl.exe")
            }
        } else {
            PathBuf::from("curl.exe")
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        PathBuf::from("curl")
    }
}

fn curl_base() -> Command {
    let mut command = Command::new(curl_program());
    command.args([
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--header",
        "User-Agent: CursorDrop",
        "--header",
        "Accept: application/vnd.github+json",
        "--header",
        "X-GitHub-Api-Version: 2022-11-28",
    ]);
    command.stdin(Stdio::null());
    command
}

pub(super) fn fetch_stdout(
    url: &str,
    max_bytes: usize,
    timeout_secs: u32,
) -> Result<Vec<u8>, String> {
    let timeout = timeout_secs.to_string();
    let max_filesize = max_bytes.to_string();
    let output = curl_base()
        .args(["--max-time", &timeout, "--max-filesize", &max_filesize])
        .arg(url)
        .stderr(Stdio::piped())
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() || output.stdout.len() > max_bytes {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr.trim();
        return Err(if detail.is_empty() {
            format!("request failed with status {}", output.status)
        } else {
            format!("request failed: {detail}")
        });
    }
    Ok(output.stdout)
}

fn percent(done: u64, total: Option<u64>) -> Option<u8> {
    let total = total?;
    if total == 0 {
        return None;
    }
    Some(u8::try_from(done.min(total) * 100 / total).unwrap_or(100))
}

pub(super) fn download_file(
    url: &str,
    path: &Path,
    max_bytes: u64,
    expected_size: Option<u64>,
    progress: &dyn Fn(Option<u8>),
) -> Result<(), String> {
    let timeout = DOWNLOAD_TIMEOUT_SECS.to_string();
    let max_filesize = max_bytes.to_string();
    let mut child = curl_base()
        .args([
            "--max-time",
            &timeout,
            "--max-filesize",
            &max_filesize,
            "--output",
        ])
        .arg(path)
        .arg(url)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| error.to_string())?;
    let mut last = None;
    loop {
        match child.try_wait().map_err(|error| error.to_string())? {
            Some(_) => break,
            None => {
                let done = fs::metadata(path).map(|meta| meta.len()).unwrap_or(0);
                let current = percent(done, expected_size);
                if current != last {
                    last = current;
                    progress(current);
                }
                std::thread::sleep(PROGRESS_POLL);
            }
        }
    }
    let output = child
        .wait_with_output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr.trim();
        return Err(if detail.is_empty() {
            format!("download failed with status {}", output.status)
        } else {
            format!("download failed: {detail}")
        });
    }
    if expected_size.is_some() && last != Some(100) {
        progress(Some(100));
    }
    Ok(())
}

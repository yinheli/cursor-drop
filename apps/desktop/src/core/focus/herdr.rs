#[cfg(unix)]
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
#[cfg(unix)]
use std::sync::atomic::Ordering;
#[cfg(unix)]
use std::time::Duration;

use super::RawAdapter;

#[cfg(unix)]
fn app_home() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("HERDR_APP_HOME") {
        return Some(PathBuf::from(home));
    }
    std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config/herdr-app"))
}

#[cfg(unix)]
pub(crate) fn socket_path() -> Option<PathBuf> {
    Some(app_home()?.join("herdr-app.sock"))
}

#[cfg(unix)]
pub(crate) fn view_path() -> Option<PathBuf> {
    Some(app_home()?.join("view.json"))
}

#[cfg(unix)]
fn exchange(request: &str, timeout: Duration) -> Option<serde_json::Value> {
    use std::io::{Read, Write};
    use std::os::unix::fs::{FileTypeExt, MetadataExt};
    use std::os::unix::net::UnixStream;
    use std::time::Instant;

    const RESPONSE_LIMIT_BYTES: usize = 4 * 1024 * 1024;

    unsafe extern "C" {
        fn geteuid() -> u32;
    }

    let path = socket_path()?;
    let metadata = std::fs::symlink_metadata(&path).ok()?;
    if !metadata.file_type().is_socket() || metadata.uid() != unsafe { geteuid() } {
        return None;
    }
    let deadline = Instant::now() + timeout;
    let mut stream = UnixStream::connect(&path).ok()?;
    stream.set_write_timeout(Some(timeout)).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.write_all(request.as_bytes()).ok()?;

    let mut line = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        if line.len() >= RESPONSE_LIMIT_BYTES || Instant::now() >= deadline {
            return None;
        }
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(read) => {
                line.extend_from_slice(&chunk[..read]);
                if line.contains(&b'\n') {
                    break;
                }
            }
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                return None;
            }
            Err(_) => return None,
        }
    }
    if line.is_empty() {
        return None;
    }
    serde_json::from_slice(&line).ok()
}

#[cfg(unix)]
pub(crate) fn query(method: &str) -> Option<serde_json::Value> {
    exchange(
        &format!("{{\"{method}\":{{}}}}\n"),
        Duration::from_millis(250),
    )
}

#[cfg(unix)]
pub(crate) fn command(method: &str, args: &serde_json::Value) -> Result<serde_json::Value, String> {
    let payload = serde_json::json!({ "do": method, "args": args }).to_string() + "\n";
    exchange(&payload, Duration::from_millis(1000))
        .ok_or_else(|| "Herdr did not answer the command".to_string())
}

#[cfg(not(unix))]
pub(crate) fn query(_method: &str) -> Option<serde_json::Value> {
    None
}

#[cfg(not(unix))]
pub(crate) fn command(
    _method: &str,
    _args: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    Err("Herdr is unavailable on this platform".to_string())
}

#[cfg(unix)]
pub(super) fn read_adapter() -> Option<RawAdapter> {
    let status = query("status")?;
    let listing = query("ls")?;
    parse_app_state(&status, &listing)
}

#[cfg(not(unix))]
pub(super) fn read_adapter() -> Option<RawAdapter> {
    None
}

fn text(value: &serde_json::Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(2048).collect())
}

fn folder_basename(folder: &str) -> Option<String> {
    folder
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .filter(|name| !name.is_empty())
        .map(str::to_string)
}

fn parse_app_state(status: &serde_json::Value, listing: &serde_json::Value) -> Option<RawAdapter> {
    let space_id = text(status.get("space")?)?;
    let tab_id = status.get("tab").and_then(text);
    let focused_pane = status.get("focused_pane").and_then(text);
    let focused_terminal = status.get("agent").and_then(text);

    let spaces = listing.get("spaces")?.as_array()?;
    let space = spaces
        .iter()
        .find(|space| {
            text(space.get("id").unwrap_or(&serde_json::Value::Null)).as_deref()
                == Some(space_id.as_str())
        })
        .or_else(|| {
            spaces.iter().find(|space| {
                space.get("active").and_then(serde_json::Value::as_bool) == Some(true)
            })
        })?;

    let workspace = space.get("name").and_then(text).or_else(|| {
        space
            .get("folder")
            .and_then(text)
            .and_then(|folder| folder_basename(&folder))
    });

    let tabs = space.get("tabs").and_then(serde_json::Value::as_array);
    let tab = tabs.and_then(|tabs| {
        tab_id
            .as_deref()
            .and_then(|tab_id| {
                tabs.iter().find(|tab| {
                    text(tab.get("id").unwrap_or(&serde_json::Value::Null)).as_deref()
                        == Some(tab_id)
                })
            })
            .or_else(|| {
                tabs.iter().find(|tab| {
                    tab.get("active").and_then(serde_json::Value::as_bool) == Some(true)
                })
            })
            .or_else(|| tabs.first())
    });
    let tab_name = tab.and_then(|tab| text(tab.get("name")?));

    let terminals = tab
        .and_then(|tab| tab.get("terminals"))
        .and_then(serde_json::Value::as_array);
    let terminal = terminals.and_then(|terminals| {
        focused_terminal
            .as_deref()
            .and_then(|id| {
                terminals.iter().find(|terminal| {
                    text(terminal.get("terminal").unwrap_or(&serde_json::Value::Null)).as_deref()
                        == Some(id)
                })
            })
            .or_else(|| {
                focused_pane.as_deref().and_then(|pane_id| {
                    terminals.iter().find(|terminal| {
                        text(terminal.get("pane").unwrap_or(&serde_json::Value::Null)).as_deref()
                            == Some(pane_id)
                    })
                })
            })
    });

    let pane_label = terminal.and_then(|terminal| text(terminal.get("name")?));
    let agent = terminal.and_then(|terminal| text(terminal.get("app")?));
    let agent_status = terminal.and_then(|terminal| text(terminal.get("status")?));

    if workspace.is_none() && tab_name.is_none() && agent.is_none() && pane_label.is_none() {
        return None;
    }

    Some(RawAdapter::Herdr {
        workspace,
        tab: tab_name,
        pane_label,
        agent,
        agent_status,
        terminal_title: None,
        cwd: None,
    })
}

#[cfg(unix)]
pub(super) fn spawn_watch(
    dirty: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
) -> Option<std::thread::JoinHandle<()>> {
    std::thread::Builder::new()
        .name("cursordrop-herdr-watch".to_string())
        .spawn(move || watch_loop(dirty, stop))
        .ok()
}

#[cfg(not(unix))]
pub(super) fn spawn_watch(
    _dirty: Arc<AtomicBool>,
    _stop: Arc<AtomicBool>,
) -> Option<std::thread::JoinHandle<()>> {
    None
}

#[cfg(unix)]
fn watch_loop(dirty: Arc<AtomicBool>, stop: Arc<AtomicBool>) {
    use std::time::SystemTime;

    // herdr-app rewrites view.json on focus changes; the 1s reconcile catches status changes.
    let Some(view_path) = view_path() else {
        return;
    };
    let mut last_fingerprint: Option<(Option<SystemTime>, u64)> = None;
    while !stop.load(Ordering::SeqCst) {
        if let Ok(metadata) = std::fs::metadata(&view_path) {
            let fingerprint = (metadata.modified().ok(), metadata.len());
            if last_fingerprint.is_some() && last_fingerprint != Some(fingerprint) {
                dirty.store(true, Ordering::SeqCst);
            }
            last_fingerprint = Some(fingerprint);
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_herdr_app_status_and_ls() {
        let status = json!({
            "space": "sp1",
            "tab": "tb1",
            "focused_pane": "p2",
            "agent": "t27"
        });
        let listing = json!({
            "spaces": [
                {
                    "id": "sp1",
                    "name": "cursor-drop",
                    "folder": "/Users/henry/workspace/github/yinheli/cursor-drop",
                    "active": true,
                    "tabs": [
                        {
                            "id": "tb1",
                            "name": "1",
                            "active": true,
                            "terminals": [
                                { "terminal": "t25", "pane": "p1", "app": "pi", "status": null, "name": null },
                                { "terminal": "t27", "pane": "p2", "app": "pi", "status": "working", "name": null }
                            ]
                        }
                    ]
                }
            ]
        });
        assert_eq!(
            parse_app_state(&status, &listing),
            Some(RawAdapter::Herdr {
                workspace: Some("cursor-drop".to_string()),
                tab: Some("1".to_string()),
                pane_label: None,
                agent: Some("pi".to_string()),
                agent_status: Some("working".to_string()),
                terminal_title: None,
                cwd: None,
            })
        );
    }

    #[test]
    fn falls_back_to_active_space_when_status_ids_are_stale() {
        let status = json!({ "space": "gone", "tab": "gone-tab", "focused_pane": "p2" });
        let listing = json!({
            "spaces": [
                {
                    "id": "sp2",
                    "name": "",
                    "folder": "/tmp/media/",
                    "active": true,
                    "tabs": [
                        {
                            "id": "tb2",
                            "name": "",
                            "active": true,
                            "terminals": [
                                { "terminal": "t3", "pane": "p2", "app": "zsh", "status": null, "name": "api" }
                            ]
                        }
                    ]
                }
            ]
        });
        let adapter = parse_app_state(&status, &listing).expect("adapter");
        assert_eq!(
            adapter,
            RawAdapter::Herdr {
                workspace: Some("media".to_string()),
                tab: None,
                pane_label: Some("api".to_string()),
                agent: Some("zsh".to_string()),
                agent_status: None,
                terminal_title: None,
                cwd: None,
            }
        );
    }

    #[test]
    fn missing_herdr_app_state_yields_none() {
        assert!(parse_app_state(&json!({}), &json!({})).is_none());
    }
}

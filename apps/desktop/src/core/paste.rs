use super::action::{ActionError, ActionFailure};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PasteSuffix {
    None,
    Enter,
    AltEnter,
}

impl PasteSuffix {
    pub(crate) fn parse(raw: &str) -> Option<Self> {
        match raw {
            "none" => Some(Self::None),
            "enter" => Some(Self::Enter),
            "alt_enter" => Some(Self::AltEnter),
            _ => None,
        }
    }
}

#[cfg(target_os = "windows")]
use windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber;

#[cfg(target_os = "windows")]
enum SavedClipboard {
    Text(String),
    Files(Vec<std::path::PathBuf>),
    Image {
        width: usize,
        height: usize,
        bytes: Vec<u8>,
    },
    Empty,
}

#[cfg(target_os = "windows")]
fn set_text_private(clipboard: &mut arboard::Clipboard, text: &str) -> Result<(), arboard::Error> {
    use arboard::SetExtWindows;

    clipboard
        .set()
        .exclude_from_monitoring()
        .exclude_from_cloud()
        .exclude_from_history()
        .text(text.to_owned())
}

#[cfg(target_os = "windows")]
fn set_image_private(
    clipboard: &mut arboard::Clipboard,
    width: usize,
    height: usize,
    bytes: Vec<u8>,
) -> Result<(), arboard::Error> {
    use arboard::SetExtWindows;

    clipboard
        .set()
        .exclude_from_monitoring()
        .exclude_from_cloud()
        .exclude_from_history()
        .image(arboard::ImageData {
            width,
            height,
            bytes: std::borrow::Cow::Owned(bytes),
        })
}

#[cfg(target_os = "windows")]
fn set_files_private(
    clipboard: &mut arboard::Clipboard,
    paths: &[std::path::PathBuf],
) -> Result<(), arboard::Error> {
    use arboard::SetExtWindows;

    clipboard.clear()?;
    clipboard
        .set()
        .exclude_from_monitoring()
        .exclude_from_cloud()
        .exclude_from_history()
        .file_list(paths)
}

#[cfg(target_os = "windows")]
fn restore_clipboard(
    clipboard: &mut arboard::Clipboard,
    saved: SavedClipboard,
) -> Result<(), arboard::Error> {
    match saved {
        SavedClipboard::Text(previous) => set_text_private(clipboard, &previous),
        SavedClipboard::Files(paths) => set_files_private(clipboard, &paths),
        SavedClipboard::Image {
            width,
            height,
            bytes,
        } => set_image_private(clipboard, width, height, bytes),
        SavedClipboard::Empty => clipboard.clear(),
    }
}

#[cfg(target_os = "windows")]
fn capture_clipboard(clipboard: &mut arboard::Clipboard) -> Result<SavedClipboard, ActionFailure> {
    match clipboard.get_text() {
        Ok(previous) => return Ok(SavedClipboard::Text(previous)),
        Err(arboard::Error::ContentNotAvailable) => {}
        Err(error) => {
            tracing::warn!("failed to read existing clipboard contents: {error}");
            return Err(ActionFailure::new(ActionError::ClipboardRead));
        }
    }
    match clipboard.get().file_list() {
        Ok(paths) if !paths.is_empty() => return Ok(SavedClipboard::Files(paths)),
        Ok(_) | Err(arboard::Error::ContentNotAvailable) => {}
        Err(error) => {
            tracing::warn!("failed to read existing clipboard file list: {error}");
            return Err(ActionFailure::new(ActionError::ClipboardRead));
        }
    }
    match clipboard.get_image() {
        Ok(image) if image.bytes.len() == image.width * image.height * 4 => {
            let (width, height) = (image.width, image.height);
            Ok(SavedClipboard::Image {
                width,
                height,
                bytes: image.bytes.into_owned(),
            })
        }
        Ok(_) | Err(arboard::Error::ContentNotAvailable) => Ok(SavedClipboard::Empty),
        Err(error) => {
            tracing::warn!("failed to read existing clipboard image: {error}");
            Err(ActionFailure::new(ActionError::ClipboardRead))
        }
    }
}

#[cfg(target_os = "windows")]
pub(crate) fn paste_text(text: &str) -> Result<(), ActionFailure> {
    use std::thread;
    use std::time::Duration;

    let mut clipboard = match arboard::Clipboard::new() {
        Ok(clipboard) => clipboard,
        Err(error) => {
            tracing::warn!("clipboard is unavailable: {error}");
            return Err(ActionFailure::new(ActionError::ClipboardRead));
        }
    };

    let saved = capture_clipboard(&mut clipboard)?;

    if let Err(error) = set_text_private(&mut clipboard, text) {
        tracing::warn!("failed to write message text to clipboard: {error}");
        if let Err(restore_error) = restore_clipboard(&mut clipboard, saved) {
            tracing::warn!("failed to restore clipboard after write failure: {restore_error}");
        }
        return Err(ActionFailure::new(ActionError::ClipboardWrite));
    }
    // SAFETY: `GetClipboardSequenceNumber` is a plain query and takes no pointers.
    let written_sequence = unsafe { GetClipboardSequenceNumber() };

    thread::sleep(Duration::from_millis(40));

    let paste_result = simulate_paste_shortcut();

    thread::sleep(Duration::from_millis(120));

    // SAFETY: as above. If another application changed the clipboard while we were pasting,
    // leave the newer contents alone instead of overwriting them with our snapshot.
    if unsafe { GetClipboardSequenceNumber() } == written_sequence {
        if let Err(error) = restore_clipboard(&mut clipboard, saved) {
            tracing::warn!("failed to restore previous clipboard contents: {error}");
        }
    } else {
        tracing::info!("clipboard changed while pasting; leaving newer contents untouched");
    }

    paste_result
}

#[cfg(target_os = "macos")]
pub(crate) fn paste_text(text: &str) -> Result<(), ActionFailure> {
    macos_clipboard::paste(text)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub(crate) fn paste_text(_text: &str) -> Result<(), ActionFailure> {
    Err(ActionFailure::new(ActionError::PasteFailed))
}

#[cfg(target_os = "macos")]
mod macos_clipboard {
    use std::thread;
    use std::time::Duration;

    use objc2::runtime::ProtocolObject;
    use objc2_app_kit::{
        NSPasteboard, NSPasteboardItem, NSPasteboardTypeString, NSPasteboardWriting,
    };
    use objc2_foundation::{NSArray, NSData, NSString};

    use super::simulate_paste_shortcut;
    use crate::core::action::{ActionError, ActionFailure};

    #[derive(Debug, Default, PartialEq, Eq)]
    struct SavedPasteboard {
        items: Vec<SavedItem>,
    }

    #[derive(Debug, PartialEq, Eq)]
    struct SavedItem {
        types: Vec<(String, Vec<u8>)>,
    }

    fn capture(pasteboard: &NSPasteboard) -> Result<SavedPasteboard, String> {
        let mut items = Vec::new();
        let mut declared_types = false;

        if let Some(pasteboard_items) = pasteboard.pasteboardItems() {
            for item in pasteboard_items.iter() {
                let types = item.types();
                declared_types |= !types.is_empty();
                let mut saved_types = Vec::new();
                for ty in types.iter() {
                    if let Some(data) = item.dataForType(&ty) {
                        saved_types.push((ty.to_string(), data.to_vec()));
                    } else {
                        tracing::debug!("clipboard type {ty} returned no data; skipping it");
                    }
                }
                if !saved_types.is_empty() {
                    items.push(SavedItem { types: saved_types });
                }
            }
        }

        if !declared_types && let Some(types) = pasteboard.types() {
            declared_types = !types.is_empty();
            let mut saved_types = Vec::new();
            for ty in types.iter() {
                if let Some(data) = pasteboard.dataForType(&ty) {
                    saved_types.push((ty.to_string(), data.to_vec()));
                }
            }
            if !saved_types.is_empty() {
                items.push(SavedItem { types: saved_types });
            }
        }

        if declared_types && items.is_empty() {
            return Err("clipboard has data types but none could be read".to_string());
        }
        Ok(SavedPasteboard { items })
    }

    fn restore(pasteboard: &NSPasteboard, saved: &SavedPasteboard) -> Result<(), String> {
        pasteboard.clearContents();
        if saved.items.is_empty() {
            return Ok(());
        }

        let mut ns_items = Vec::with_capacity(saved.items.len());
        for saved_item in &saved.items {
            let item = NSPasteboardItem::new();
            for (ty, bytes) in &saved_item.types {
                let ns_type = NSString::from_str(ty);
                let data = NSData::with_bytes(bytes);
                if !item.setData_forType(&data, &ns_type) {
                    tracing::warn!("failed to restore clipboard type {ty}");
                }
            }
            ns_items.push(item);
        }
        let writers: Vec<&ProtocolObject<dyn NSPasteboardWriting>> = ns_items
            .iter()
            .map(|item| ProtocolObject::from_ref(&**item))
            .collect();
        let objects = NSArray::from_slice(&writers);
        if pasteboard.writeObjects(&objects) {
            Ok(())
        } else {
            Err("NSPasteboard writeObjects returned false".to_string())
        }
    }

    pub(super) fn paste(text: &str) -> Result<(), ActionFailure> {
        let pasteboard = NSPasteboard::generalPasteboard();
        let saved = match capture(&pasteboard) {
            Ok(saved) => saved,
            Err(error) => {
                tracing::warn!("failed to snapshot existing clipboard: {error}");
                return Err(ActionFailure::new(ActionError::ClipboardRead));
            }
        };

        pasteboard.clearContents();
        let ns_text = NSString::from_str(text);
        if !pasteboard.setString_forType(&ns_text, unsafe { NSPasteboardTypeString }) {
            tracing::warn!("failed to write message text to clipboard");
            if let Err(error) = restore(&pasteboard, &saved) {
                tracing::warn!("failed to restore clipboard after write failure: {error}");
            }
            return Err(ActionFailure::new(ActionError::ClipboardWrite));
        }
        let written_change_count = pasteboard.changeCount();

        thread::sleep(Duration::from_millis(40));
        let paste_result = simulate_paste_shortcut();
        thread::sleep(Duration::from_millis(120));

        if pasteboard.changeCount() == written_change_count {
            if let Err(error) = restore(&pasteboard, &saved) {
                tracing::warn!("failed to restore previous clipboard contents: {error}");
            }
        } else {
            tracing::info!("clipboard changed while pasting; leaving newer contents untouched");
        }

        paste_result
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn data_for<'a>(saved: &'a SavedPasteboard, index: usize, ty: &str) -> Option<&'a [u8]> {
            saved
                .items
                .get(index)?
                .types
                .iter()
                .find_map(|(name, bytes)| (name == ty).then_some(bytes.as_slice()))
        }

        #[test]
        fn snapshots_and_restores_all_types_and_items() {
            let name = NSString::from_str(&format!(
                "cursordrop-test-{}-{}",
                std::process::id(),
                crate::core::config::random_urlsafe(8)
            ));
            let pasteboard = NSPasteboard::pasteboardWithName(&name);
            let original = SavedPasteboard {
                items: vec![
                    SavedItem {
                        types: vec![
                            (
                                "public.utf8-plain-text".to_string(),
                                "第一条".as_bytes().to_vec(),
                            ),
                            (
                                "public.file-url".to_string(),
                                b"file:///tmp/hello%20world.txt".to_vec(),
                            ),
                        ],
                    },
                    SavedItem {
                        types: vec![
                            ("public.html".to_string(), b"<b>second</b>".to_vec()),
                            ("public.tiff".to_string(), vec![0, 1, 2, 3, 255]),
                        ],
                    },
                ],
            };

            restore(&pasteboard, &original).expect("seed temporary pasteboard");
            let captured = capture(&pasteboard).expect("capture temporary pasteboard");
            assert_eq!(captured.items.len(), 2);

            pasteboard.clearContents();
            let message = NSString::from_str("sent message");
            assert!(pasteboard.setString_forType(&message, unsafe { NSPasteboardTypeString }));
            restore(&pasteboard, &captured).expect("restore temporary pasteboard");
            let after = capture(&pasteboard).expect("capture restored pasteboard");

            assert_eq!(after.items.len(), 2);
            assert_eq!(
                data_for(&after, 0, "public.utf8-plain-text"),
                Some("第一条".as_bytes())
            );
            assert_eq!(
                data_for(&after, 0, "public.file-url"),
                Some(b"file:///tmp/hello%20world.txt".as_slice())
            );
            assert_eq!(
                data_for(&after, 1, "public.html"),
                Some(b"<b>second</b>".as_slice())
            );
            assert_eq!(
                data_for(&after, 1, "public.tiff"),
                Some(&[0, 1, 2, 3, 255][..])
            );

            restore(&pasteboard, &SavedPasteboard::default()).expect("clear temporary pasteboard");
            assert!(
                pasteboard
                    .pasteboardItems()
                    .is_none_or(|items| items.is_empty())
            );
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn simulate_paste_shortcut() -> Result<(), ActionFailure> {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};

    let mut enigo = match Enigo::new(&Settings::default()) {
        Ok(enigo) => enigo,
        Err(error) => {
            tracing::warn!("failed to initialize input simulation: {error}");
            return Err(ActionFailure::new(ActionError::PasteFailed));
        }
    };

    #[cfg(target_os = "macos")]
    let modifier = Key::Meta;
    #[cfg(target_os = "windows")]
    let modifier = Key::Control;

    if let Err(error) = enigo.key(modifier, Direction::Press) {
        tracing::warn!("failed to press paste modifier: {error}");
        return Err(ActionFailure::new(ActionError::PasteFailed));
    }

    // Fixed virtual-key codes: Windows `Key::Unicode` fails on non-Latin layouts, and macOS
    // TIS lookup traps off the main queue. KeyCode 9 is kVK_ANSI_V.
    #[cfg(target_os = "macos")]
    let paste_key = Key::Other(9);
    #[cfg(target_os = "windows")]
    let paste_key = Key::V;

    let click_result = enigo.key(paste_key, Direction::Click);
    let release_result = enigo.key(modifier, Direction::Release);

    match (click_result, release_result) {
        (Ok(()), Ok(())) => Ok(()),
        (Err(error), _) | (_, Err(error)) => {
            tracing::warn!("failed to simulate paste shortcut: {error}");
            Err(ActionFailure::new(ActionError::PasteFailed))
        }
    }
}

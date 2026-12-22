#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(error) = cursordrop::ui::launch() {
        eprintln!("Cursor Drop failed to start: {error}");
    }
}

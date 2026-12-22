//! Build-time steps for the desktop crate:
//!
//! 1. Build the built-in phone themes (Vite + React + TypeScript + Tailwind) with Bun into
//!    `themes/.build/`, which `rust-embed` compiles into the binary. The build output is not
//!    committed; `themes/<id>/manifest.json` remains source and is copied alongside the bundle.
//! 2. On Windows, embed the executable icon and version metadata.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=../../assets/icon.ico");

    build_themes();

    // Build scripts always run for the host, so inspect the target through Cargo's env rather
    // than `#[cfg(target_os = "windows")]`.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let mut resource = winresource::WindowsResource::new();
    resource
        .set_icon("../../assets/icon.ico")
        .set("ProductName", "Cursor Drop")
        .set("CompanyName", "yinheli")
        .set("FileDescription", "落字 / Cursor Drop")
        .set("LegalCopyright", "Copyright (c) 2026 yinheli")
        .set("OriginalFilename", "cursordrop.exe");
    if let Err(error) = resource.compile() {
        panic!("failed to embed Windows resources: {error}");
    }
}

fn build_themes() {
    let manifest_dir =
        PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let themes_dir = manifest_dir.join("../../themes");
    let themes_dir = themes_dir
        .canonicalize()
        .unwrap_or_else(|error| panic!("failed to locate themes directory: {error}"));
    let build_dir = themes_dir.join(".build");

    track_inputs(&themes_dir);

    let bun_version = Command::new("bun")
        .arg("--version")
        .output()
        .unwrap_or_else(|error| {
            panic!("Bun is required to build the built-in themes (https://bun.sh): {error}")
        });
    if !bun_version.status.success() {
        panic!(
            "`bun --version` failed: {}",
            String::from_utf8_lossy(&bun_version.stderr).trim()
        );
    }

    // `--frozen-lockfile` makes this a fast no-op when `node_modules` matches `bun.lock`.
    run_bun(&themes_dir, &["install", "--frozen-lockfile"]);
    run_bun(&themes_dir, &["run", "build"]);

    if !build_dir.join("index.html").is_file() {
        panic!("theme build did not produce themes/.build/index.html");
    }
    println!("cargo:rerun-if-changed={}", build_dir.display());

    for entry in fs::read_dir(&themes_dir).expect("failed to read themes directory") {
        let entry = entry.expect("failed to read themes entry");
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        if entry.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let manifest = dir.join("manifest.json");
        if !manifest.is_file() {
            continue;
        }
        let id = entry.file_name();
        let target_dir = build_dir.join(&id);
        fs::create_dir_all(&target_dir).expect("failed to create embedded theme directory");
        fs::copy(&manifest, target_dir.join("manifest.json"))
            .expect("failed to copy theme manifest into build output");
        println!("cargo:rerun-if-changed={}", manifest.display());
    }
}

fn run_bun(themes_dir: &Path, args: &[&str]) {
    let status = Command::new("bun")
        .args(args)
        .current_dir(themes_dir)
        .status()
        .unwrap_or_else(|error| panic!("failed to run `bun {}`: {error}", args.join(" ")));
    if !status.success() {
        panic!(
            "`bun {}` failed in {} with {status}",
            args.join(" "),
            themes_dir.display()
        );
    }
}

fn track_inputs(themes_dir: &Path) {
    println!(
        "cargo:rerun-if-changed={}",
        themes_dir.join("package.json").display()
    );
    println!(
        "cargo:rerun-if-changed={}",
        themes_dir.join("bun.lock").display()
    );
    println!(
        "cargo:rerun-if-changed={}",
        themes_dir.join("vite.config.ts").display()
    );
    println!(
        "cargo:rerun-if-changed={}",
        themes_dir.join("tsconfig.json").display()
    );
    println!(
        "cargo:rerun-if-changed={}",
        themes_dir.join("index.html").display()
    );
    walk_inputs(&themes_dir.join("src"));
    for entry in fs::read_dir(themes_dir).expect("failed to read themes directory") {
        let entry = entry.expect("failed to read themes entry");
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if !entry.path().is_dir()
            || name.starts_with('.')
            || name == "src"
            || name == "node_modules"
        {
            continue;
        }
        walk_inputs(&entry.path());
    }
}

fn walk_inputs(path: &Path) {
    let Ok(metadata) = fs::metadata(path) else {
        return;
    };
    println!("cargo:rerun-if-changed={}", path.display());
    if !metadata.is_dir() {
        return;
    }
    let Ok(read_dir) = fs::read_dir(path) else {
        return;
    };
    for entry in read_dir.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name == "node_modules" || name == ".build" {
            continue;
        }
        walk_inputs(&entry.path());
    }
}

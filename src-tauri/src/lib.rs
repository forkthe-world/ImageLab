use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri_plugin_dialog::DialogExt;

struct StartupFiles(Mutex<Vec<PathBuf>>);

#[derive(Serialize)]
struct OpenedFilePayload {
    name: String,
    mime: String,
    bytes: Vec<u8>,
}

fn infer_mime(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "imagelab" => "application/vnd.imagelab+zip",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn is_supported_startup_ext(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "imagelab" | "png" | "jpg" | "jpeg" | "webp" | "svg"
    )
}

fn read_payload(path: &Path) -> Result<OpenedFilePayload, String> {
    let bytes = std::fs::read(path).map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    Ok(OpenedFilePayload {
        name,
        mime: infer_mime(path).to_string(),
        bytes,
    })
}

#[tauri::command]
async fn save_file_bytes(
    app: tauri::AppHandle,
    default_name: String,
    bytes: Vec<u8>,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_file_name(&default_name);
        if !extensions.is_empty() {
            let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
            builder = builder.add_filter(&filter_name, &ext_refs);
        }
        let picked = builder.blocking_save_file();
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path = file_path
            .into_path()
            .map_err(|e| format!("Invalid save path: {e}"))?;
        std::fs::write(&path, &bytes)
            .map_err(|e| format!("Failed to write {}: {e}", path.display()))?;
        Ok(Some(path.to_string_lossy().to_string()))
    })
    .await
    .map_err(|e| format!("Save task failed: {e}"))?
}

#[tauri::command]
async fn open_file_bytes(
    app: tauri::AppHandle,
    filter_name: String,
    extensions: Vec<String>,
    multiple: bool,
) -> Result<Vec<OpenedFilePayload>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        if !extensions.is_empty() {
            let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
            builder = builder.add_filter(&filter_name, &ext_refs);
        }
        let paths: Vec<PathBuf> = if multiple {
            let Some(picked) = builder.blocking_pick_files() else {
                return Ok(Vec::new());
            };
            picked
                .into_iter()
                .filter_map(|fp| fp.into_path().ok())
                .collect()
        } else {
            let Some(picked) = builder.blocking_pick_file() else {
                return Ok(Vec::new());
            };
            match picked.into_path() {
                Ok(p) => vec![p],
                Err(_) => Vec::new(),
            }
        };

        let mut out = Vec::with_capacity(paths.len());
        for p in paths {
            out.push(read_payload(&p)?);
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("Open task failed: {e}"))?
}

#[tauri::command]
fn take_startup_files(state: tauri::State<'_, StartupFiles>) -> Result<Vec<OpenedFilePayload>, String> {
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "Startup file lock poisoned".to_string())?;
    let paths: Vec<PathBuf> = guard.drain(..).collect();
    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        if p.is_file() {
            out.push(read_payload(&p)?);
        }
    }
    Ok(out)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_files: Vec<PathBuf> = std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .filter(|p| is_supported_startup_ext(p) && p.is_file())
        .collect();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(StartupFiles(Mutex::new(initial_files)))
        .invoke_handler(tauri::generate_handler![
            save_file_bytes,
            open_file_bytes,
            take_startup_files
        ])
        .run(tauri::generate_context!())
        .expect("error while running ImageLab Tauri application");
}


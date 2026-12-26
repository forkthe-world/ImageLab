mod raw_decode;
mod tether;
#[cfg(windows)]
mod wpd_ptp;

use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use tauri::{DragDropEvent, Emitter, Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

struct StartupFiles(Mutex<Vec<PathBuf>>);
struct StartupFolder(Mutex<Option<PathBuf>>);
#[derive(Default)]
struct DragHoverKinds(Mutex<HashMap<String, &'static str>>);

#[derive(Default)]
struct AuthorizedScope {
    files: HashSet<PathBuf>,
    folders: HashSet<PathBuf>,
}

impl AuthorizedScope {
    fn authorize_file(&mut self, path: &Path) {
        self.files.insert(normalize_path(path));
    }

    fn authorize_folder(&mut self, path: &Path) {
        self.folders.insert(normalize_path(path));
    }

    fn can_read(&self, path: &Path) -> bool {
        let norm = normalize_path(path);
        if self.files.contains(&norm) {
            return true;
        }
        if let Some(parent) = norm.parent() {
            if self.folders.contains(&normalize_path(parent)) {
                return true;
            }
        }
        false
    }

    fn can_write(&self, path: &Path) -> bool {
        let norm = normalize_path(path);
        if self.files.contains(&norm) {
            return true;
        }
        if let Some(parent) = norm.parent() {
            if self.folders.contains(&normalize_path(parent)) {
                let is_sidecar = norm
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(is_project_ext)
                    .unwrap_or(false);
                if is_sidecar {
                    return true;
                }
            }
        }
        false
    }

    fn is_authorized_folder(&self, path: &Path) -> bool {
        self.folders.contains(&normalize_path(path))
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeFileMeta {
    path: String,
    name: String,
    mime: String,
    size: u64,
    last_modified_ms: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeSavePick {
    path: String,
    name: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeFolderMeta {
    path: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeShootScanResult {
    folder_path: String,
    folder_name: String,
    photos: Vec<NativeFileMeta>,
    sidecars: Vec<NativeFileMeta>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeDragHoverPayload {
    hovering: bool,
    x: Option<f64>,
    y: Option<f64>,
    nx: Option<f64>,
    ny: Option<f64>,
    drag_kind: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeDropPayload {
    files: Vec<NativeFileMeta>,
    folder: Option<NativeFolderMeta>,
    x: Option<f64>,
    y: Option<f64>,
    nx: Option<f64>,
    ny: Option<f64>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct DetachedWindowInfo {
    label: String,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

fn is_allowed_detached_label(label: &str) -> bool {
    if label.len() < 15 || label.len() > 64 {
        return false;
    }
    if !(label.starts_with("imagelab-view-") || label.starts_with("imagelab-panel-")) {
        return false;
    }
    label
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct MonitorGeometry {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    work_x: i32,
    work_y: i32,
    work_w: u32,
    work_h: u32,
    scale: f64,
}

impl MonitorGeometry {
    fn contains(&self, px: i32, py: i32) -> bool {
        px >= self.x
            && px < self.x.saturating_add(self.width as i32)
            && py >= self.y
            && py < self.y.saturating_add(self.height as i32)
    }

    fn center(&self) -> (f64, f64) {
        (
            self.x as f64 + self.width as f64 * 0.5,
            self.y as f64 + self.height as f64 * 0.5,
        )
    }

    fn from_tauri(mon: &tauri::Monitor) -> Self {
        let pos = mon.position();
        let size = mon.size();
        let wa = mon.work_area();
        Self {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
            work_x: wa.position.x,
            work_y: wa.position.y,
            work_w: wa.size.width.max(320),
            work_h: wa.size.height.max(240),
            scale: mon.scale_factor().max(0.5),
        }
    }
}

fn find_monitor_on_side(
    monitors: &[MonitorGeometry],
    main_idx: usize,
    side: &str,
) -> Option<usize> {
    let main = monitors.get(main_idx)?;
    let (mcx, mcy) = main.center();
    let mut best: Option<(usize, f64)> = None;
    for (idx, m) in monitors.iter().enumerate() {
        if idx == main_idx {
            continue;
        }
        let (cx, cy) = m.center();
        let dx = cx - mcx;
        let dy = cy - mcy;
        let matches = match side {
            "right" => dx > main.width as f64 * 0.25 && dx.abs() >= dy.abs() * 0.5,
            "left" => dx < -(main.width as f64 * 0.25) && dx.abs() >= dy.abs() * 0.5,
            "top" => dy < -(main.height as f64 * 0.25) && dy.abs() >= dx.abs() * 0.5,
            "bottom" => dy > main.height as f64 * 0.25 && dy.abs() >= dx.abs() * 0.5,
            _ => false,
        };
        if !matches {
            continue;
        }
        let dist = dx.hypot(dy);
        if best.map(|(_, d)| dist < d).unwrap_or(true) {
            best = Some((idx, dist));
        }
    }
    best.map(|(idx, _)| idx)
}

fn pick_target_monitor(
    monitors: &[MonitorGeometry],
    main_idx: Option<usize>,
    cursor_phys: Option<(i32, i32)>,
    prefer_side: Option<&str>,
) -> Option<usize> {
    if monitors.is_empty() {
        return None;
    }

    // 1. Explicit cursor drop onto a non-main monitor always wins
    if let Some((cx, cy)) = cursor_phys {
        if let Some(idx) = monitors.iter().position(|m| m.contains(cx, cy)) {
            if Some(idx) != main_idx {
                return Some(idx);
            }
        }
    }

    // 2. Explicit tear-off / split side picks the adjacent monitor in that direction
    if let (Some(mi), Some(side)) = (main_idx, prefer_side) {
        if let Some(idx) = find_monitor_on_side(monitors, mi, side) {
            return Some(idx);
        }
    }

    // 3. Explicit cursor drop inside main monitor when no neighbor exists on that side
    if let Some((cx, cy)) = cursor_phys {
        if let Some(idx) = monitors.iter().position(|m| m.contains(cx, cy)) {
            return Some(idx);
        }
    }

    // 4. 1-click pop-out with multiple monitors: prefer right -> left -> bottom -> top -> any non-main
    if let Some(mi) = main_idx {
        for side in ["right", "left", "bottom", "top"] {
            if let Some(idx) = find_monitor_on_side(monitors, mi, side) {
                return Some(idx);
            }
        }
        if let Some(idx) = (0..monitors.len()).find(|&i| i != mi) {
            return Some(idx);
        }
        return Some(mi);
    }

    Some(0)
}

fn clamp_detached_size(width: f64, height: f64) -> (f64, f64) {
    let w = if width.is_finite() {
        width.clamp(260.0, 3840.0)
    } else {
        860.0
    };
    let h = if height.is_finite() {
        height.clamp(220.0, 2160.0)
    } else {
        640.0
    };
    (w, h)
}

fn normalize_path(path: &Path) -> PathBuf {
    if let Ok(canon) = std::fs::canonicalize(path) {
        return canon;
    }
    if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
        if let Ok(canon_parent) = std::fs::canonicalize(parent) {
            return canon_parent.join(name);
        }
    }
    path.to_path_buf()
}

fn percent_decode_utf8(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).map_err(|_| "Invalid UTF-8 in path header".to_string())
}

fn is_project_ext(ext: &str) -> bool {
    ext.eq_ignore_ascii_case("ilb") || ext.eq_ignore_ascii_case("imagelab")
}

fn infer_mime(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if let Some(raw_mime) = raw_decode::infer_raw_mime(ext.as_str()) {
        return raw_mime;
    }
    match ext.as_str() {
        "ilb" | "imagelab" => "application/vnd.imagelab+zip",
        "psd" | "psb" => "image/vnd.adobe.photoshop",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "jfif" => "image/jpeg",
        _ => "application/octet-stream",
    }
}

fn is_supported_open_ext(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if raw_decode::is_raw_extension(ext.as_str()) {
        return true;
    }
    matches!(
        ext.as_str(),
        "ilb"
            | "imagelab"
            | "psd"
            | "png"
            | "jpg"
            | "jpeg"
            | "jfif"
            | "webp"
            | "svg"
            | "avif"
            | "gif"
            | "bmp"
            | "tif"
            | "tiff"
    )
}

fn classify_drag_entry_kind(is_dir: bool, path: &Path) -> Option<&'static str> {
    if is_dir {
        return Some("folder");
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if is_project_ext(ext.as_str()) || ext == "psd" || raw_decode::is_raw_extension(ext.as_str()) {
        return Some("document");
    }
    if matches!(
        ext.as_str(),
        "png"
            | "jpg"
            | "jpeg"
            | "jfif"
            | "webp"
            | "svg"
            | "avif"
            | "gif"
            | "bmp"
            | "tif"
            | "tiff"
    ) {
        return Some("image");
    }
    None
}

fn classify_drag_entries(entries: impl IntoIterator<Item = &'static str>) -> &'static str {
    let mut has_folder = false;
    let mut has_doc = false;
    let mut has_image = false;
    for kind in entries {
        match kind {
            "folder" => has_folder = true,
            "document" => has_doc = true,
            "image" => has_image = true,
            _ => {}
        }
    }
    if has_folder && (has_image || has_doc) {
        "mixed"
    } else if has_folder {
        "folder"
    } else if has_image {
        "image"
    } else if has_doc {
        "document"
    } else {
        "unsupported"
    }
}

fn classify_drag_kind(paths: &[PathBuf]) -> &'static str {
    if paths.is_empty() {
        return "image";
    }
    classify_drag_entries(paths.iter().filter_map(|p| {
        if p.is_dir() {
            Some("folder")
        } else if p.is_file() {
            classify_drag_entry_kind(false, p)
        } else {
            None
        }
    }))
}

fn is_supported_shoot_image(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    if name.starts_with('.') {
        return false;
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if raw_decode::is_raw_extension(ext.as_str()) {
        return true;
    }
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "avif" | "gif" | "bmp")
}

fn build_file_meta(path: &Path) -> Result<NativeFileMeta, String> {
    let meta =
        std::fs::metadata(path).map_err(|e| format!("Failed to inspect {}: {e}", path.display()))?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();
    let last_modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(NativeFileMeta {
        path: path.to_string_lossy().to_string(),
        name,
        mime: infer_mime(path).to_string(),
        size: meta.len(),
        last_modified_ms,
    })
}

fn build_folder_meta(path: &Path) -> NativeFolderMeta {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Shoot Folder")
        .to_string();
    NativeFolderMeta {
        path: path.to_string_lossy().to_string(),
        name,
    }
}

fn write_bytes_atomic(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent();
    if let Some(dir) = parent {
        if let Some(stem) = target.file_name().and_then(|n| n.to_str()) {
            let tmp = dir.join(format!(".{stem}.{}.tmp", std::process::id()));
            if std::fs::write(&tmp, bytes).is_ok() {
                if std::fs::rename(&tmp, target).is_ok() {
                    return Ok(());
                }
                let _ = std::fs::remove_file(&tmp);
            }
        }
    }
    std::fs::write(target, bytes)
        .map_err(|e| format!("Failed to write {}: {e}", target.display()))
}

#[tauri::command]
async fn pick_save_file(
    app: tauri::AppHandle,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
    default_name: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<NativeSavePick>, String> {
    let picked_path = tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file().set_file_name(&default_name);
        if !extensions.is_empty() {
            let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
            builder = builder.add_filter(&filter_name, &ext_refs);
        }
        let Some(file_path) = builder.blocking_save_file() else {
            return Ok(None);
        };
        let path = file_path
            .into_path()
            .map_err(|e| format!("Invalid save path: {e}"))?;
        Ok::<Option<PathBuf>, String>(Some(path))
    })
    .await
    .map_err(|e| format!("Save dialog failed: {e}"))??;

    let Some(path) = picked_path else {
        return Ok(None);
    };

    {
        let mut guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        guard.authorize_file(&path);
    }

    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("project.ilb")
        .to_string();

    Ok(Some(NativeSavePick {
        path: path.to_string_lossy().to_string(),
        name,
    }))
}

#[tauri::command]
async fn pick_open_files(
    app: tauri::AppHandle,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
    filter_name: String,
    extensions: Vec<String>,
    multiple: bool,
) -> Result<Vec<NativeFileMeta>, String> {
    let paths = tauri::async_runtime::spawn_blocking(move || {
        let mut builder = app.dialog().file();
        if !extensions.is_empty() {
            let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
            builder = builder.add_filter(&filter_name, &ext_refs);
        }
        let picked: Vec<PathBuf> = if multiple {
            let Some(files) = builder.blocking_pick_files() else {
                return Ok(Vec::new());
            };
            files.into_iter().filter_map(|fp| fp.into_path().ok()).collect()
        } else {
            let Some(file) = builder.blocking_pick_file() else {
                return Ok(Vec::new());
            };
            match file.into_path() {
                Ok(p) => vec![p],
                Err(_) => Vec::new(),
            }
        };
        Ok::<Vec<PathBuf>, String>(picked)
    })
    .await
    .map_err(|e| format!("Open dialog failed: {e}"))??;

    let mut out = Vec::with_capacity(paths.len());
    let mut guard = scope
        .lock()
        .map_err(|_| "Authorized scope lock poisoned".to_string())?;
    for path in paths {
        if path.is_file() {
            guard.authorize_file(&path);
            out.push(build_file_meta(&path)?);
        }
    }
    Ok(out)
}

#[tauri::command]
async fn read_file_binary(
    path: String,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<tauri::ipc::Response, String> {
    let target = PathBuf::from(&path);
    {
        let guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        if !guard.can_read(&target) {
            return Err(format!("Access denied for {}", target.display()));
        }
    }

    let bytes = tauri::async_runtime::spawn_blocking(move || {
        std::fs::read(&target).map_err(|e| format!("Failed to read {}: {e}", target.display()))
    })
    .await
    .map_err(|e| format!("Read task failed: {e}"))??;

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn write_file_binary(
    request: tauri::ipc::Request<'_>,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<(), String> {
    let raw_header = request
        .headers()
        .get("x-imagelab-path")
        .ok_or_else(|| "Missing x-imagelab-path header".to_string())?
        .to_str()
        .map_err(|_| "Invalid x-imagelab-path header".to_string())?;
    let decoded_path = percent_decode_utf8(raw_header)?;
    let target = PathBuf::from(&decoded_path);

    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw binary request body".to_string());
    };
    let payload = bytes.to_vec();

    {
        let guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        if !guard.can_write(&target) {
            return Err(format!("Write access denied for {}", target.display()));
        }
    }

    tauri::async_runtime::spawn_blocking(move || write_bytes_atomic(&target, &payload))
        .await
        .map_err(|e| format!("Write task failed: {e}"))?
}

#[tauri::command]
fn take_startup_files(
    state: tauri::State<'_, StartupFiles>,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<Vec<NativeFileMeta>, String> {
    let paths: Vec<PathBuf> = {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Startup file lock poisoned".to_string())?;
        guard.drain(..).collect()
    };

    let mut out = Vec::with_capacity(paths.len());
    let mut scope_guard = scope
        .lock()
        .map_err(|_| "Authorized scope lock poisoned".to_string())?;
    for path in paths {
        if path.is_file() {
            scope_guard.authorize_file(&path);
            out.push(build_file_meta(&path)?);
        }
    }
    Ok(out)
}

#[tauri::command]
fn take_startup_folder(
    state: tauri::State<'_, StartupFolder>,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<Option<NativeFolderMeta>, String> {
    let maybe_dir = {
        let mut guard = state
            .0
            .lock()
            .map_err(|_| "Startup folder lock poisoned".to_string())?;
        guard.take()
    };
    let Some(dir) = maybe_dir else {
        return Ok(None);
    };
    if !dir.is_dir() {
        return Ok(None);
    }
    let mut scope_guard = scope
        .lock()
        .map_err(|_| "Authorized scope lock poisoned".to_string())?;
    scope_guard.authorize_folder(&dir);
    Ok(Some(build_folder_meta(&dir)))
}

#[tauri::command]
async fn pick_shoot_folder(
    app: tauri::AppHandle,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<Option<NativeFolderMeta>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let Some(folder) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
        let path = folder
            .into_path()
            .map_err(|e| format!("Invalid folder path: {e}"))?;
        Ok::<Option<PathBuf>, String>(Some(path))
    })
    .await
    .map_err(|e| format!("Folder dialog failed: {e}"))??;

    let Some(dir) = picked else {
        return Ok(None);
    };
    if !dir.is_dir() {
        return Ok(None);
    }

    {
        let mut guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        guard.authorize_folder(&dir);
    }

    Ok(Some(build_folder_meta(&dir)))
}

#[tauri::command]
async fn scan_shoot_folder(
    folder_path: String,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<NativeShootScanResult, String> {
    let dir = PathBuf::from(&folder_path);
    {
        let guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        if !guard.is_authorized_folder(&dir) {
            return Err(format!("Folder access denied for {}", dir.display()));
        }
    }

    let dir_clone = dir.clone();
    let (photos, sidecars, to_authorize) = tauri::async_runtime::spawn_blocking(move || {
        let entries = std::fs::read_dir(&dir_clone)
            .map_err(|e| format!("Failed to read folder {}: {e}", dir_clone.display()))?;
        let mut photos = Vec::new();
        let mut sidecars = Vec::new();
        let mut auth_paths = Vec::new();

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_sidecar = path
                .extension()
                .and_then(|e| e.to_str())
                .map(is_project_ext)
                .unwrap_or(false);
            if is_sidecar {
                if let Ok(meta) = build_file_meta(&path) {
                    auth_paths.push(path);
                    sidecars.push(meta);
                }
            } else if is_supported_shoot_image(&path) {
                if let Ok(meta) = build_file_meta(&path) {
                    auth_paths.push(path);
                    photos.push(meta);
                }
            }
        }
        Ok::<(Vec<NativeFileMeta>, Vec<NativeFileMeta>, Vec<PathBuf>), String>((
            photos, sidecars, auth_paths,
        ))
    })
    .await
    .map_err(|e| format!("Folder scan failed: {e}"))??;

    {
        let mut guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        for path in to_authorize {
            guard.authorize_file(&path);
        }
    }

    let folder_meta = build_folder_meta(&dir);
    Ok(NativeShootScanResult {
        folder_path: folder_meta.path,
        folder_name: folder_meta.name,
        photos,
        sidecars,
    })
}

#[tauri::command]
async fn raw_extract_preview(
    path: String,
    max_edge: Option<u32>,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<tauri::ipc::Response, String> {
    let target = PathBuf::from(&path);
    {
        let guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        if !guard.can_read(&target) {
            return Err(format!("Access denied for {}", target.display()));
        }
    }
    let edge = max_edge.unwrap_or(512);
    let packet = tauri::async_runtime::spawn_blocking(move || {
        raw_decode::extract_preview_packet(&target, edge)
    })
    .await
    .map_err(|e| format!("RAW preview task failed: {e}"))??;

    Ok(tauri::ipc::Response::new(packet))
}

#[tauri::command]
async fn raw_decode_linear(
    path: String,
    max_edge: Option<u32>,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<tauri::ipc::Response, String> {
    let target = PathBuf::from(&path);
    {
        let guard = scope
            .lock()
            .map_err(|_| "Authorized scope lock poisoned".to_string())?;
        if !guard.can_read(&target) {
            return Err(format!("Access denied for {}", target.display()));
        }
    }
    let edge = max_edge.unwrap_or(2560);
    let packet = tauri::async_runtime::spawn_blocking(move || {
        raw_decode::decode_linear_packet(&target, edge)
    })
    .await
    .map_err(|e| format!("RAW decode task failed: {e}"))??;

    Ok(tauri::ipc::Response::new(packet))
}

#[tauri::command]
async fn confirm_close_unsaved(
    app: tauri::AppHandle,
    dirty_count: usize,
) -> Result<bool, String> {
    let body = if dirty_count <= 1 {
        "You have unsaved changes in this project. Discard changes and quit ImageLab?".to_string()
    } else {
        format!(
            "You have unsaved changes in {dirty_count} open projects. Discard changes and quit ImageLab?"
        )
    };
    let confirmed = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .message(body)
            .title("Unsaved Changes — ImageLab")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Discard & Quit".to_string(),
                "Cancel".to_string(),
            ))
            .blocking_show()
    })
    .await
    .map_err(|e| format!("Confirm dialog failed: {e}"))?;

    Ok(confirmed)
}

#[tauri::command]
async fn spawn_detached_window(
    app: tauri::AppHandle,
    label: String,
    url_path: String,
    title: String,
    x: Option<f64>,
    y: Option<f64>,
    width: f64,
    height: f64,
    prefer_side: Option<String>,
    auto_maximize: Option<bool>,
) -> Result<(), String> {
    if !is_allowed_detached_label(&label) {
        return Err(format!("Invalid detached window label: {label}"));
    }
    if !url_path.starts_with("/?") {
        return Err("Detached window URL must be an internal relative studio route".to_string());
    }

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let (w, h) = clamp_detached_size(width, height);
    let is_view = label.starts_with("imagelab-view-");
    let should_maximize = auto_maximize.unwrap_or(is_view);
    let is_dark = url_path.contains("theme=dark");
    let bg = if is_dark {
        tauri::window::Color(0x13, 0x0f, 0x0c, 0xff)
    } else {
        tauri::window::Color(0xf9, 0xf6, 0xf1, 0xff)
    };

    // Inspect monitor topology to place directly on target/side monitor with mixed-DPI accuracy
    let main_win = app.get_webview_window("main");
    let main_scale = main_win
        .as_ref()
        .and_then(|mw| mw.scale_factor().ok())
        .unwrap_or(1.0)
        .max(0.5);
    let tauri_monitors = main_win
        .as_ref()
        .and_then(|mw| mw.available_monitors().ok())
        .or_else(|| app.available_monitors().ok())
        .unwrap_or_default();
    let monitors: Vec<MonitorGeometry> = tauri_monitors
        .iter()
        .map(MonitorGeometry::from_tauri)
        .collect();
    let main_mon = main_win
        .as_ref()
        .and_then(|mw| mw.current_monitor().ok().flatten())
        .map(|m| MonitorGeometry::from_tauri(&m));
    let main_idx = main_mon.and_then(|mm| {
        monitors
            .iter()
            .position(|m| m.x == mm.x && m.y == mm.y && m.width == mm.width && m.height == mm.height)
    });

    let cursor_phys = match (x, y) {
        (Some(px), Some(py)) if px.is_finite() && py.is_finite() => {
            Some(((px * main_scale).round() as i32, (py * main_scale).round() as i32))
        }
        _ => None,
    };
    let target_mon = pick_target_monitor(&monitors, main_idx, cursor_phys, prefer_side.as_deref())
        .and_then(|idx| monitors.get(idx).copied());

    let win = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::App(url_path.into()))
        .title(&title)
        .inner_size(w, h)
        .min_inner_size(260.0, 220.0)
        .background_color(bg)
        .decorations(false)
        .shadow(true)
        .resizable(true)
        .visible(false)
        .build()
        .map_err(|e| format!("Failed to spawn detached window {label}: {e}"))?;

    if let Some(m) = target_mon {
        if should_maximize {
            // Set clean 82% restored normal bounds inside target monitor's work area before maximizing
            let norm_w = ((m.work_w as f64 * 0.82).round() as u32)
                .clamp((320.0 * m.scale) as u32, m.work_w);
            let norm_h = ((m.work_h as f64 * 0.82).round() as u32)
                .clamp((240.0 * m.scale) as u32, m.work_h);
            let norm_x = m.work_x + ((m.work_w.saturating_sub(norm_w)) / 2) as i32;
            let norm_y = m.work_y + ((m.work_h.saturating_sub(norm_h)) / 2) as i32;
            let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(norm_w, norm_h)));
            let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
                norm_x, norm_y,
            )));
            let _ = win.show();
            let _ = win.maximize();
            let _ = win.set_focus();
        } else {
            let phys_w = ((w * m.scale).round() as u32).clamp(260, m.work_w);
            let phys_h = ((h * m.scale).round() as u32).clamp(220, m.work_h);
            let max_x = m.work_x + m.work_w.saturating_sub(phys_w) as i32;
            let max_y = m.work_y + m.work_h.saturating_sub(phys_h) as i32;
            let (px, py) = match cursor_phys {
                Some((cx, cy)) if m.contains(cx, cy) => {
                    (cx.clamp(m.work_x, max_x), cy.clamp(m.work_y, max_y))
                }
                _ => {
                    let pad = (24.0 * m.scale).round() as i32;
                    let init_x = if prefer_side.as_deref() == Some("left") {
                        max_x.saturating_sub(pad).max(m.work_x)
                    } else {
                        (m.work_x + pad).min(max_x)
                    };
                    (init_x, (m.work_y + pad).min(max_y))
                }
            };
            let _ = win.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(phys_w, phys_h)));
            let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(px, py)));
            let _ = win.show();
            let _ = win.set_focus();
        }
    } else {
        if let (Some(px), Some(py)) = (x, y) {
            if px.is_finite() && py.is_finite() {
                let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(px, py)));
            }
        }
        let _ = win.show();
        if should_maximize {
            let _ = win.maximize();
        }
        let _ = win.set_focus();
    }

    Ok(())
}

#[tauri::command]
async fn close_detached_window(app: tauri::AppHandle, label: String) -> Result<(), String> {
    if !is_allowed_detached_label(&label) {
        return Err(format!("Invalid detached window label: {label}"));
    }
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.destroy();
    }
    Ok(())
}

#[tauri::command]
async fn list_detached_windows(app: tauri::AppHandle) -> Vec<DetachedWindowInfo> {
    let mut out = Vec::new();
    for (label, win) in app.webview_windows() {
        if !is_allowed_detached_label(&label) {
            continue;
        }
        let pos = win.outer_position().ok();
        let size = win.inner_size().ok();
        let scale = win.scale_factor().unwrap_or(1.0).max(0.5);
        out.push(DetachedWindowInfo {
            label,
            x: pos.map(|p| (p.x as f64 / scale).round() as i32).unwrap_or(100),
            y: pos.map(|p| (p.y as f64 / scale).round() as i32).unwrap_or(100),
            width: size.map(|s| (s.width as f64 / scale).round() as u32).unwrap_or(820),
            height: size.map(|s| (s.height as f64 / scale).round() as u32).unwrap_or(620),
        });
    }
    out
}

#[tauri::command]
async fn close_all_detached_windows(app: tauri::AppHandle) -> Result<(), String> {
    let labels: Vec<String> = app
        .webview_windows()
        .keys()
        .filter(|l| is_allowed_detached_label(l))
        .cloned()
        .collect();
    for label in labels {
        if let Some(win) = app.get_webview_window(&label) {
            let _ = win.destroy();
        }
    }
    Ok(())
}

#[tauri::command]
async fn tether_discover() -> Result<Vec<tether::TetherCameraDevice>, String> {
    tauri::async_runtime::spawn_blocking(tether::discover_cameras)
        .await
        .map_err(|e| format!("Camera discovery task failed: {}", e))
}

#[tauri::command]
async fn tether_connect(
    transport: tether::TetherTransport,
    endpoint: String,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<tether::TetherCameraState, String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.connect(transport, &endpoint))
        .await
        .map_err(|e| format!("Camera connect task failed: {}", e))?
}

#[tauri::command]
async fn tether_disconnect(
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<(), String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.disconnect())
        .await
        .map_err(|e| format!("Camera disconnect task failed: {}", e))?
}

#[tauri::command]
async fn tether_get_state(
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<tether::TetherCameraState, String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.get_state())
        .await
        .map_err(|e| format!("Camera state task failed: {}", e))?
}

#[tauri::command]
async fn tether_set_setting(
    key: String,
    value: String,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<tether::TetherCameraState, String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.set_setting(&key, &value))
        .await
        .map_err(|e| format!("Camera setting task failed: {}", e))?
}

#[tauri::command]
async fn tether_trigger_af(
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<(), String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.trigger_af())
        .await
        .map_err(|e| format!("Camera AF task failed: {}", e))?
}

#[tauri::command]
async fn tether_toggle_liveview(
    enabled: bool,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<bool, String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.toggle_liveview(enabled))
        .await
        .map_err(|e| format!("Live View toggle task failed: {}", e))?
}

#[tauri::command]
async fn tether_liveview_frame(
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<tauri::ipc::Response, String> {
    let mgr = Arc::clone(manager.inner());
    let bytes = tauri::async_runtime::spawn_blocking(move || mgr.fetch_liveview_frame())
        .await
        .map_err(|e| format!("Live View frame task failed: {}", e))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn tether_capture(
    download_folder: Option<String>,
    auto_af: bool,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<tether::TetherCaptureResult, String> {
    let verified_folder = if let Some(ref f) = download_folder {
        let p = PathBuf::from(f);
        let guard = scope.lock().map_err(|e| e.to_string())?;
        if !guard.is_authorized_folder(&p) {
            return Err("Shoot folder is not authorized for tethered downloads".into());
        }
        Some(p)
    } else {
        None
    };
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || {
        mgr.capture_shot(verified_folder.as_deref(), auto_af)
    })
    .await
    .map_err(|e| format!("Camera capture task failed: {}", e))?
}

#[tauri::command]
async fn tether_focus_at(
    nx: f32,
    ny: f32,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<(), String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.focus_at(nx, ny))
        .await
        .map_err(|e| format!("Focus point task failed: {}", e))?
}

#[tauri::command]
async fn tether_set_liveview_zoom(
    zoom: u8,
    nx: Option<f32>,
    ny: Option<f32>,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<u8, String> {
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.set_liveview_zoom(zoom, nx, ny))
        .await
        .map_err(|e| format!("Live View zoom task failed: {}", e))?
}

fn utc_ymd_today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Howard Hinnant civil-from-days algorithm (UTC YYYY-MM-DD)
    let z = (secs / 86_400) as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{:04}-{:02}-{:02}", year, m, d)
}

/// Automatically creates (if needed) and authorizes a dated Shoot Session folder inside
/// Pictures/ImageLab Shoots/ so tethered capture works immediately with zero picker clicks.
#[tauri::command]
fn ensure_default_shoot_folder(
    app: tauri::AppHandle,
    session_label: Option<String>,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
) -> Result<NativeFolderMeta, String> {
    let base_root = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().document_dir())
        .or_else(|_| app.path().home_dir())
        .map_err(|e| format!("Could not resolve Pictures directory: {}", e))?;
    let shoots_root = base_root.join("ImageLab Shoots");

    let safe_label: String = session_label
        .unwrap_or_else(|| "Tether_Session".into())
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>()
        .trim_matches('_')
        .chars()
        .take(32)
        .collect();
    let folder_name = if safe_label.is_empty() {
        utc_ymd_today()
    } else {
        format!("{}_{}", utc_ymd_today(), safe_label)
    };
    let target = shoots_root.join(&folder_name);
    std::fs::create_dir_all(&target)
        .map_err(|e| format!("Could not create Shoot folder {}: {}", target.display(), e))?;
    {
        let mut guard = scope.lock().map_err(|e| e.to_string())?;
        guard.authorize_folder(&target);
    }
    Ok(build_folder_meta(&target))
}

#[tauri::command]
async fn tether_poll_new_shots(
    download_folder: String,
    scope: tauri::State<'_, Mutex<AuthorizedScope>>,
    manager: tauri::State<'_, Arc<tether::TetherManager>>,
) -> Result<Vec<tether::TetherSavedFile>, String> {
    let p = PathBuf::from(&download_folder);
    {
        let guard = scope.lock().map_err(|e| e.to_string())?;
        if !guard.is_authorized_folder(&p) {
            return Err("Shoot folder is not authorized for tethered downloads".into());
        }
    }
    let mgr = Arc::clone(manager.inner());
    tauri::async_runtime::spawn_blocking(move || mgr.poll_new_shots(&p))
        .await
        .map_err(|e| format!("Camera poll task failed: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut initial_files: Vec<PathBuf> = Vec::new();
    let mut initial_folder: Option<PathBuf> = None;
    for arg in std::env::args_os().skip(1) {
        let p = PathBuf::from(arg);
        if p.is_file() && is_supported_open_ext(&p) {
            initial_files.push(p);
        } else if p.is_dir() && initial_folder.is_none() {
            initial_folder = Some(p);
        }
    }

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init());

    #[cfg(desktop)]
    {
        builder = builder
            .plugin(
                tauri_plugin_window_state::Builder::default()
                    .with_filter(|label| label == "main")
                    .build(),
            )
            .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.unminimize();
                    let _ = win.show();
                    let _ = win.set_focus();
                }

                let mut opened_files = Vec::new();
                let mut opened_folder: Option<NativeFolderMeta> = None;
                let scope_state = app.state::<Mutex<AuthorizedScope>>();

                if let Ok(mut guard) = scope_state.lock() {
                    for arg in argv.iter().skip(1) {
                        let path = PathBuf::from(arg);
                        if path.is_file() && is_supported_open_ext(&path) {
                            guard.authorize_file(&path);
                            if let Ok(meta) = build_file_meta(&path) {
                                opened_files.push(meta);
                            }
                        } else if path.is_dir() && opened_folder.is_none() {
                            guard.authorize_folder(&path);
                            opened_folder = Some(build_folder_meta(&path));
                        }
                    }
                }

                if !opened_files.is_empty() {
                    let _ = app.emit("imagelab://open-files", opened_files);
                }
                if let Some(folder) = opened_folder {
                    let _ = app.emit("imagelab://open-folder", folder);
                }
            }));
    }

    builder
        .manage(StartupFiles(Mutex::new(initial_files)))
        .manage(StartupFolder(Mutex::new(initial_folder)))
        .manage(DragHoverKinds::default())
        .manage(Mutex::new(AuthorizedScope::default()))
        .manage(Arc::new(tether::TetherManager::default()))
        .on_window_event(|window, event| {
            let label = window.label().to_string();
            if let WindowEvent::Destroyed = event {
                if let Ok(mut kinds) = window.app_handle().state::<DragHoverKinds>().0.lock() {
                    kinds.remove(&label);
                }
                if label == "main" {
                    let app = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move {
                        let secondary: Vec<String> = app
                            .webview_windows()
                            .keys()
                            .filter(|l| is_allowed_detached_label(l))
                            .cloned()
                            .collect();
                        for sec_label in secondary {
                            if let Some(sec_win) = app.get_webview_window(&sec_label) {
                                let _ = sec_win.destroy();
                            }
                        }
                    });
                } else if is_allowed_detached_label(&label) {
                    let pos = window.outer_position().ok();
                    let size = window.inner_size().ok();
                    let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
                    let info = DetachedWindowInfo {
                        label: label.clone(),
                        x: pos.map(|p| (p.x as f64 / scale).round() as i32).unwrap_or(100),
                        y: pos.map(|p| (p.y as f64 / scale).round() as i32).unwrap_or(100),
                        width: size.map(|s| (s.width as f64 / scale).round() as u32).unwrap_or(820),
                        height: size.map(|s| (s.height as f64 / scale).round() as u32).unwrap_or(620),
                    };
                    if let Some(main_win) = window.app_handle().get_webview_window("main") {
                        let _ = main_win.emit("imagelab://detached-closed", info);
                    }
                }
            }
            if let WindowEvent::DragDrop(drop_event) = event {
                let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
                // Normalize against physical inner_size so 100/125/150/200% DPI & WebView2 zoom match CSS 1:1.
                let inner = window.inner_size().ok();
                let to_norm = |pos: &tauri::PhysicalPosition<f64>| -> (Option<f64>, Option<f64>) {
                    match inner {
                        Some(sz) if sz.width > 0 && sz.height > 0 => (
                            Some(pos.x / sz.width as f64),
                            Some(pos.y / sz.height as f64),
                        ),
                        _ => (None, None),
                    }
                };
                match drop_event {
                    DragDropEvent::Enter { paths, position } => {
                        let kind = classify_drag_kind(paths);
                        if let Ok(mut kinds) =
                            window.app_handle().state::<DragHoverKinds>().0.lock()
                        {
                            kinds.insert(label.clone(), kind);
                        }
                        if kind == "unsupported" {
                            let _ = window.emit(
                                "imagelab://drag-hover",
                                NativeDragHoverPayload {
                                    hovering: false,
                                    x: None,
                                    y: None,
                                    nx: None,
                                    ny: None,
                                    drag_kind: Some("unsupported".to_string()),
                                },
                            );
                        } else {
                            let lp = position.to_logical::<f64>(scale);
                            let (nx, ny) = to_norm(position);
                            let _ = window.emit(
                                "imagelab://drag-hover",
                                NativeDragHoverPayload {
                                    hovering: true,
                                    x: Some(lp.x),
                                    y: Some(lp.y),
                                    nx,
                                    ny,
                                    drag_kind: Some(kind.to_string()),
                                },
                            );
                        }
                    }
                    DragDropEvent::Over { position } => {
                        let kind = window
                            .app_handle()
                            .state::<DragHoverKinds>()
                            .0
                            .lock()
                            .ok()
                            .and_then(|kinds| kinds.get(&label).copied())
                            .unwrap_or("image");
                        if kind != "unsupported" {
                            let lp = position.to_logical::<f64>(scale);
                            let (nx, ny) = to_norm(position);
                            let _ = window.emit(
                                "imagelab://drag-hover",
                                NativeDragHoverPayload {
                                    hovering: true,
                                    x: Some(lp.x),
                                    y: Some(lp.y),
                                    nx,
                                    ny,
                                    drag_kind: Some(kind.to_string()),
                                },
                            );
                        }
                    }
                    DragDropEvent::Leave => {
                        if let Ok(mut kinds) =
                            window.app_handle().state::<DragHoverKinds>().0.lock()
                        {
                            kinds.remove(&label);
                        }
                        let _ = window.emit(
                            "imagelab://drag-hover",
                            NativeDragHoverPayload {
                                hovering: false,
                                x: None,
                                y: None,
                                nx: None,
                                ny: None,
                                drag_kind: None,
                            },
                        );
                    }
                    DragDropEvent::Drop { paths, position } => {
                        if let Ok(mut kinds) =
                            window.app_handle().state::<DragHoverKinds>().0.lock()
                        {
                            kinds.remove(&label);
                        }
                        let lp = position.to_logical::<f64>(scale);
                        let (nx, ny) = to_norm(position);
                        let _ = window.emit(
                            "imagelab://drag-hover",
                            NativeDragHoverPayload {
                                hovering: false,
                                x: None,
                                y: None,
                                nx: None,
                                ny: None,
                                drag_kind: None,
                            },
                        );
                        let mut files = Vec::new();
                        let mut folder: Option<NativeFolderMeta> = None;
                        let scope_state = window.app_handle().state::<Mutex<AuthorizedScope>>();

                        if let Ok(mut guard) = scope_state.lock() {
                            for path in paths {
                                if path.is_file() && is_supported_open_ext(path) {
                                    guard.authorize_file(path);
                                    if let Ok(meta) = build_file_meta(path) {
                                        files.push(meta);
                                    }
                                } else if path.is_dir() && folder.is_none() {
                                    guard.authorize_folder(path);
                                    folder = Some(build_folder_meta(path));
                                }
                            }
                        }

                        if !files.is_empty() || folder.is_some() {
                            let _ = window.emit(
                                "imagelab://native-drop",
                                NativeDropPayload {
                                    files,
                                    folder,
                                    x: Some(lp.x),
                                    y: Some(lp.y),
                                    nx,
                                    ny,
                                },
                            );
                        }
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            pick_save_file,
            pick_open_files,
            read_file_binary,
            write_file_binary,
            take_startup_files,
            take_startup_folder,
            pick_shoot_folder,
            ensure_default_shoot_folder,
            scan_shoot_folder,
            raw_extract_preview,
            raw_decode_linear,
            tether_discover,
            tether_connect,
            tether_disconnect,
            tether_get_state,
            tether_set_setting,
            tether_trigger_af,
            tether_focus_at,
            tether_set_liveview_zoom,
            tether_toggle_liveview,
            tether_liveview_frame,
            tether_capture,
            tether_poll_new_shots,
            confirm_close_unsaved,
            spawn_detached_window,
            close_detached_window,
            list_detached_windows,
            close_all_detached_windows
        ])
        .build(tauri::generate_context!())
        .expect("error while building ImageLab Tauri application")
        .run(|_app, _event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                let mut opened_files = Vec::new();
                let mut opened_folder: Option<NativeFolderMeta> = None;
                let scope_state = _app.state::<Mutex<AuthorizedScope>>();
                if let Ok(mut guard) = scope_state.lock() {
                    for url in urls {
                        if let Ok(path) = url.to_file_path() {
                            if path.is_file() && is_supported_open_ext(&path) {
                                guard.authorize_file(&path);
                                if let Ok(meta) = build_file_meta(&path) {
                                    opened_files.push(meta);
                                }
                            } else if path.is_dir() && opened_folder.is_none() {
                                guard.authorize_folder(&path);
                                opened_folder = Some(build_folder_meta(&path));
                            }
                        }
                    }
                }
                if !opened_files.is_empty() {
                    let _ = _app.emit("imagelab://open-files", opened_files);
                }
                if let Some(folder) = opened_folder {
                    let _ = _app.emit("imagelab://open-folder", folder);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf8_percent_encoded_paths() {
        let encoded = "C%3A%5CUsers%5Celiea%5CMod%C3%A8les%5Cmon%20projet.imagelab";
        assert_eq!(
            percent_decode_utf8(encoded).unwrap(),
            r"C:\Users\eliea\Modèles\mon projet.imagelab"
        );
    }

    #[test]
    fn authorized_scope_enforces_file_and_sidecar_boundaries() {
        let tmp_dir = std::env::temp_dir().join(format!("imagelab_scope_test_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&tmp_dir);
        let photo = tmp_dir.join("shot01.jpg");
        let sidecar = tmp_dir.join("shot01.ilb");
        let legacy_sidecar = tmp_dir.join("shot01.imagelab");
        let rogue = tmp_dir.join("evil.exe");
        let _ = std::fs::write(&photo, b"jpg");

        let mut scope = AuthorizedScope::default();
        assert!(!scope.can_read(&photo));
        assert!(!scope.can_write(&sidecar));
        assert!(!scope.can_write(&legacy_sidecar));

        scope.authorize_folder(&tmp_dir);
        assert!(scope.can_read(&photo));
        assert!(scope.can_write(&sidecar));
        assert!(scope.can_write(&legacy_sidecar));
        assert!(!scope.can_write(&rogue));
        assert!(!scope.can_write(&photo));

        scope.authorize_file(&photo);
        assert!(scope.can_write(&photo));

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn infers_supported_mimes() {
        assert_eq!(infer_mime(Path::new("a.ilb")), "application/vnd.imagelab+zip");
        assert_eq!(infer_mime(Path::new("a.imagelab")), "application/vnd.imagelab+zip");
        assert!(is_supported_open_ext(Path::new("design.ILB")));
        assert_eq!(infer_mime(Path::new("a.psd")), "image/vnd.adobe.photoshop");
        assert!(is_supported_open_ext(Path::new("design.PSD")));
        assert_eq!(infer_mime(Path::new("a.PNG")), "image/png");
        assert_eq!(infer_mime(Path::new("a.jpeg")), "image/jpeg");
        assert_eq!(infer_mime(Path::new("IMG_0001.CR3")), "image/x-canon-cr3");
        assert_eq!(infer_mime(Path::new("DSC0123.ARW")), "image/x-sony-arw");
        assert!(is_supported_open_ext(Path::new("IMG_0001.CR3")));
        assert!(is_supported_shoot_image(Path::new("IMG_0001.CR3")));
        assert!(is_supported_shoot_image(Path::new("DSC001.NEF")));
        assert!(is_supported_shoot_image(Path::new("DSCF01.RAF")));
    }

    #[test]
    fn validates_detached_window_labels_and_clamps_size() {
        assert!(is_allowed_detached_label("imagelab-view-v123"));
        assert!(is_allowed_detached_label("imagelab-panel-layers_1"));
        assert!(!is_allowed_detached_label("main"));
        assert!(!is_allowed_detached_label("imagelab-view-../evil"));
        assert!(!is_allowed_detached_label("imagelab-view-"));
        assert_eq!(clamp_detached_size(120.0, 9999.0), (260.0, 2160.0));
        assert_eq!(clamp_detached_size(f64::NAN, 500.0), (860.0, 500.0));
    }

    #[test]
    fn picks_target_monitor_by_cursor_side_and_fallback() {
        let left = MonitorGeometry {
            x: -1920,
            y: 0,
            width: 1920,
            height: 1080,
            work_x: -1920,
            work_y: 0,
            work_w: 1920,
            work_h: 1040,
            scale: 1.0,
        };
        let center_main = MonitorGeometry {
            x: 0,
            y: 0,
            width: 2560,
            height: 1440,
            work_x: 0,
            work_y: 0,
            work_w: 2560,
            work_h: 1400,
            scale: 1.25,
        };
        let right = MonitorGeometry {
            x: 2560,
            y: 0,
            width: 1920,
            height: 1080,
            work_x: 2560,
            work_y: 0,
            work_w: 1920,
            work_h: 1040,
            scale: 1.0,
        };
        let three = [left, center_main, right];

        // 1-click pop-out prefers right side monitor first
        assert_eq!(pick_target_monitor(&three, Some(1), None, None), Some(2));
        // Tear-off / pop-out toward left picks left monitor
        assert_eq!(pick_target_monitor(&three, Some(1), None, Some("left")), Some(0));
        // Cursor physically inside left monitor overrides prefer_side
        assert_eq!(
            pick_target_monitor(&three, Some(1), Some((-500, 400)), Some("right")),
            Some(0)
        );
        // Cursor barely past right border (still inside main) falls back to right neighbor via prefer_side
        assert_eq!(
            pick_target_monitor(&three, Some(1), Some((2540, 400)), Some("right")),
            Some(2)
        );
        // Dual monitor with only a left neighbor picks left on 1-click pop-out
        assert_eq!(pick_target_monitor(&[left, center_main], Some(1), None, None), Some(0));
        // Single monitor falls back to main monitor
        assert_eq!(pick_target_monitor(&[center_main], Some(0), None, Some("right")), Some(0));
    }

    #[test]
    fn classifies_drag_entry_and_batch_kinds() {
        assert_eq!(classify_drag_entry_kind(true, Path::new("shoot")), Some("folder"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("art.ilb")), Some("document"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("old.imagelab")), Some("document"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("comp.psd")), Some("document"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("IMG_01.CR3")), Some("document"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("photo.webp")), Some("image"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("scan.TIFF")), Some("image"));
        assert_eq!(classify_drag_entry_kind(false, Path::new("notes.txt")), None);

        assert_eq!(classify_drag_entries(["image"]), "image");
        assert_eq!(classify_drag_entries(["document"]), "document");
        assert_eq!(classify_drag_entries(["folder"]), "folder");
        assert_eq!(classify_drag_entries(["image", "document"]), "image");
        assert_eq!(classify_drag_entries(["folder", "image"]), "mixed");
        assert_eq!(classify_drag_entries(["folder", "document"]), "mixed");
        assert_eq!(classify_drag_entries([]), "unsupported");
    }
}


// Native Camera Tethering Engine (Canon CCAPI + SSDP Discovery + USB PnP / gphoto2 Bridge)
// -----------------------------------------------------------------------------------------
// MIT-0 clean, zero Zadig driver swaps on Windows.
// Supports:
//   1. Canon CCAPI over Wi-Fi / USB-IP (EOS R, RP, R5, R6, R6 II, R7, R8, R10, R50, R100, etc.)
//      - SSDP multicast auto-discovery + direct IP connect (private/local networks only)
//      - Version-agnostic endpoint resolver (/ccapi -> ver100..ver130)
//      - Live exposure settings (Av, Tv, ISO, EV, WB, Drive, Quality) + abilities
//      - Remote AF, Shutter Capture, physical-shutter /event/polling, and Live View JPEG frames
//   2. Optional gphoto2 USB-PTP bridge (2,500+ Canon/Sony/Nikon/Fuji cameras when gphoto2 is on PATH)
//   3. Windows PnP / WPD USB camera detection (lists plugged-in USB cameras cleanly with zero drivers)

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::net::{IpAddr, UdpSocket};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, UNIX_EPOCH};

/// Resolves the `gphoto2` CLI executable across PATH and standard macOS Homebrew / Linux prefixes
/// (macOS Finder-launched `.app` bundles do not inherit `/opt/homebrew/bin` in `PATH`).
pub fn resolve_gphoto2_binary() -> PathBuf {
    #[cfg(not(windows))]
    {
        for candidate in [
            "/opt/homebrew/bin/gphoto2",
            "/usr/local/bin/gphoto2",
            "/usr/bin/gphoto2",
            "/bin/gphoto2",
        ] {
            let p = Path::new(candidate);
            if p.is_file() {
                return p.to_path_buf();
            }
        }
    }
    PathBuf::from("gphoto2")
}

/// Formats `gphoto2` stderr with actionable OS-specific remediation when macOS `PTPCamera`
/// or Linux `gvfs-gphoto2` holds an exclusive USB lock on the camera.
pub fn format_gphoto2_error(stderr: &str) -> String {
    let trimmed = stderr.trim();
    let lower = trimmed.to_ascii_lowercase();
    let is_usb_busy = lower.contains("could not claim the usb device")
        || lower.contains("error (-53")
        || lower.contains("error (-60")
        || lower.contains("device is busy");
    if is_usb_busy {
        #[cfg(target_os = "macos")]
        return format!(
            "{trimmed} — macOS PTPCamera is holding the USB camera. Close Photos/Image Capture or run `killall PTPCamera` in Terminal, then retry."
        );
        #[cfg(target_os = "linux")]
        return format!(
            "{trimmed} — Another process (gvfs-gphoto2 / file manager) mounted the camera. Unmount the camera in your file manager (`gio mount -u`) and retry."
        );
        #[cfg(not(any(target_os = "macos", target_os = "linux")))]
        return format!(
            "{trimmed} — Camera USB interface is currently claimed by another application. Close other camera tools and retry."
        );
    }
    if trimmed.is_empty() {
        "gphoto2 command failed".to_string()
    } else {
        trimmed.to_string()
    }
}

fn list_gphoto2_camera_files(port: &str) -> Option<Vec<(usize, String)>> {
    let out = Command::new(resolve_gphoto2_binary())
        .args(["--port", port, "--list-files"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let txt = String::from_utf8_lossy(&out.stdout);
    let mut files = Vec::new();
    for line in txt.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix('#') {
            let mut parts = rest.split_whitespace();
            if let (Some(num_str), Some(name)) = (parts.next(), parts.next()) {
                if let Ok(idx) = num_str.parse::<usize>() {
                    files.push((idx, name.to_string()));
                }
            }
        }
    }
    Some(files)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum TetherTransport {
    CanonCcapi,
    WpdUsb,
    Gphoto2Usb,
    UsbDetected,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TetherCameraDevice {
    pub id: String,
    pub name: String,
    pub manufacturer: String,
    pub transport: TetherTransport,
    pub endpoint: String,
    pub controllable: bool,
    pub hint: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct TetherSettingControl {
    pub value: String,
    pub ability: Vec<String>,
    #[serde(default)]
    pub writable: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct TetherCameraSettings {
    pub shooting_mode: Option<TetherSettingControl>,
    pub av: Option<TetherSettingControl>,
    pub tv: Option<TetherSettingControl>,
    pub iso: Option<TetherSettingControl>,
    pub exposure: Option<TetherSettingControl>,
    pub wb: Option<TetherSettingControl>,
    pub color_temp: Option<TetherSettingControl>,
    pub drive: Option<TetherSettingControl>,
    pub metering: Option<TetherSettingControl>,
    pub picture_style: Option<TetherSettingControl>,
    pub quality: Option<TetherSettingControl>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TetherCameraState {
    pub connected: bool,
    pub device: Option<TetherCameraDevice>,
    pub firmware: Option<String>,
    pub lens: Option<String>,
    pub battery_level: Option<String>,
    pub battery_quality: Option<String>,
    pub shots_remaining: Option<u64>,
    pub live_view_active: bool,
    #[serde(default = "default_zoom")]
    pub live_view_zoom: u8,
    pub settings: TetherCameraSettings,
}

fn default_zoom() -> u8 {
    1
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TetherSavedFile {
    pub path: String,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub last_modified_ms: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TetherCaptureResult {
    pub saved_files: Vec<TetherSavedFile>,
    pub message: String,
}

#[derive(Clone)]
enum ActiveSession {
    Ccapi {
        base_url: String,
        device: TetherCameraDevice,
        firmware: Option<String>,
        endpoints: HashMap<String, String>,
        live_view_active: bool,
    },
    #[cfg(windows)]
    Wpd {
        handle: Arc<crate::wpd_ptp::WpdCameraHandle>,
    },
    Gphoto2 {
        port: String,
        device: TetherCameraDevice,
        live_view_active: bool,
        known_files: Arc<Mutex<HashSet<String>>>,
    },
}

pub struct TetherManager {
    session: Mutex<Option<ActiveSession>>,
}

impl Default for TetherManager {
    fn default() -> Self {
        Self {
            session: Mutex::new(None),
        }
    }
}

fn http_agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(3))
        .timeout_read(Duration::from_secs(8))
        .timeout_write(Duration::from_secs(5))
        .build()
}

fn http_agent_short() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_millis(1200))
        .timeout_read(Duration::from_millis(2000))
        .timeout_write(Duration::from_millis(1200))
        .build()
}

/// Normalizes a user-provided Canon CCAPI host/URL and validates that it targets a local/private network.
pub fn normalize_ccapi_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Enter a camera IP address (e.g. 192.168.1.2:8080)".into());
    }
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else if trimmed.contains(':') {
        format!("http://{}", trimmed)
    } else {
        format!("http://{}:8080", trimmed)
    };

    let without_scheme = with_scheme
        .strip_prefix("http://")
        .or_else(|| with_scheme.strip_prefix("https://"))
        .ok_or_else(|| "Unsupported URL scheme".to_string())?;
    let host_port = without_scheme.split('/').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("").trim();
    if host.is_empty() {
        return Err("Invalid camera host".into());
    }

    let is_local_host = host.eq_ignore_ascii_case("localhost")
        || host.ends_with(".local")
        || host
            .parse::<IpAddr>()
            .map(|ip| match ip {
                IpAddr::V4(v4) => {
                    v4.is_private() || v4.is_loopback() || v4.is_link_local()
                }
                IpAddr::V6(v6) => v6.is_loopback(),
            })
            .unwrap_or(false);

    if !is_local_host {
        return Err(
            "Camera tethering only connects to local/private IP addresses (e.g. 192.168.x.x)".into(),
        );
    }

    let base = if let Some(idx) = with_scheme.find("/ccapi") {
        with_scheme[..idx].to_string()
    } else {
        with_scheme
    };
    Ok(base)
}

/// Parses an SSDP response packet and extracts the `LOCATION:` header if present.
pub fn parse_ssdp_location(packet: &str) -> Option<String> {
    for line in packet.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed
            .strip_prefix("LOCATION:")
            .or_else(|| trimmed.strip_prefix("Location:"))
            .or_else(|| trimmed.strip_prefix("location:"))
        {
            let url = rest.trim();
            if !url.is_empty() {
                return Some(url.to_string());
            }
        }
    }
    None
}

/// Resolves `/ccapi` root JSON into a map of logical endpoint suffix -> full URL (preferring newest ver130..ver100).
pub fn resolve_ccapi_endpoints(base_url: &str, root: &Value) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let versions = ["ver100", "ver110", "ver120", "ver130", "ver140"];
    for ver in versions {
        if let Some(arr) = root.get(ver).and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(path) = item.get("path").and_then(|p| p.as_str()) {
                    // Example path: "/ccapi/ver100/shooting/settings/av"
                    let prefix = format!("/ccapi/{}/", ver);
                    if let Some(logical) = path.strip_prefix(&prefix) {
                        let full = format!("{}{}", base_url, path);
                        map.insert(logical.to_string(), full);
                    }
                }
            }
        }
    }
    map
}

/// Parses a Canon CCAPI `/shooting/settings` response into structured exposure controls.
pub fn parse_ccapi_settings(json: &Value) -> TetherCameraSettings {
    fn extract_str_control(root: &Value, key: &str) -> Option<TetherSettingControl> {
        let obj = root.get(key)?;
        let val = obj
            .get("value")
            .and_then(|v| {
                if let Some(s) = v.as_str() {
                    Some(s.to_string())
                } else if let Some(n) = v.as_i64() {
                    Some(n.to_string())
                } else {
                    None
                }
            })
            .unwrap_or_default();
        let ability = obj
            .get("ability")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| {
                        if let Some(s) = x.as_str() {
                            Some(s.to_string())
                        } else if let Some(n) = x.as_i64() {
                            Some(n.to_string())
                        } else {
                            None
                        }
                    })
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        if val.is_empty() && ability.is_empty() {
            return None;
        }
        let writable = ability.len() > 1;
        Some(TetherSettingControl {
            value: val,
            ability,
            writable,
        })
    }

    let color_temp = json.get("colortemperature").and_then(|obj| {
        let cur = obj.get("value").and_then(|v| v.as_i64())?;
        let mut ability = Vec::new();
        if let Some(ab) = obj.get("ability") {
            let min = ab.get("min").and_then(|v| v.as_i64()).unwrap_or(2500);
            let max = ab.get("max").and_then(|v| v.as_i64()).unwrap_or(10000);
            let step = ab.get("step").and_then(|v| v.as_i64()).unwrap_or(100).max(50);
            let mut k = min;
            while k <= max {
                ability.push(format!("{}", k));
                k += step;
            }
        }
        let writable = ability.len() > 1;
        Some(TetherSettingControl {
            value: format!("{}", cur),
            ability,
            writable,
        })
    });

    let quality = json.get("stillimagequality").and_then(|obj| {
        let val = obj.get("value")?;
        let raw = val.get("raw").and_then(|v| v.as_str()).unwrap_or("none");
        let jpeg = val.get("jpeg").and_then(|v| v.as_str()).unwrap_or("none");
        let combined = match (raw, jpeg) {
            ("none", j) => format!("JPEG ({})", j),
            (r, "none") => format!("RAW ({})", r),
            (r, j) => format!("RAW ({}) + JPEG ({})", r, j),
        };
        let mut ability = Vec::new();
        if let Some(ab) = obj.get("ability") {
            let raws: Vec<&str> = ab
                .get("raw")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
                .unwrap_or_else(|| vec!["raw", "craw", "none"]);
            let jpegs: Vec<&str> = ab
                .get("jpeg")
                .and_then(|v| v.as_array())
                .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
                .unwrap_or_else(|| vec!["large_fine", "none"]);
            for r in &raws {
                if *r != "none" {
                    ability.push(format!("{}|none", r));
                    if let Some(j) = jpegs.iter().find(|j| **j != "none") {
                        ability.push(format!("{}|{}", r, j));
                    }
                }
            }
            if let Some(j) = jpegs.iter().find(|j| **j != "none") {
                ability.push(format!("none|{}", j));
            }
        }
        let writable = ability.len() > 1;
        Some(TetherSettingControl {
            value: combined,
            ability,
            writable,
        })
    });

    TetherCameraSettings {
        shooting_mode: extract_str_control(json, "shootingmodedial"),
        av: extract_str_control(json, "av"),
        tv: extract_str_control(json, "tv"),
        iso: extract_str_control(json, "iso"),
        exposure: extract_str_control(json, "exposure"),
        wb: extract_str_control(json, "wb"),
        color_temp,
        drive: extract_str_control(json, "drive"),
        metering: extract_str_control(json, "metering"),
        picture_style: extract_str_control(json, "picturestyle"),
        quality,
    }
}

fn ssdp_discover_ccapi() -> Vec<TetherCameraDevice> {
    let mut found = Vec::new();
    let Ok(sock) = UdpSocket::bind("0.0.0.0:0") else {
        return found;
    };
    let _ = sock.set_read_timeout(Some(Duration::from_millis(250)));
    let probe = concat!(
        "M-SEARCH * HTTP/1.1\r\n",
        "HOST: 239.255.255.250:1900\r\n",
        "MAN: \"ssdp:discover\"\r\n",
        "MX: 1\r\n",
        "ST: urn:schemas-canon-com:service:ICPO-CameraControlAPIService:1\r\n\r\n"
    );
    if sock.send_to(probe.as_bytes(), "239.255.255.250:1900").is_err() {
        return found;
    }

    let deadline = Instant::now() + Duration::from_millis(900);
    let mut seen_bases = std::collections::HashSet::new();
    let mut buf = [0u8; 2048];
    let agent = http_agent_short();

    while Instant::now() < deadline {
        match sock.recv_from(&mut buf) {
            Ok((len, addr)) => {
                let text = String::from_utf8_lossy(&buf[..len]);
                let candidate = parse_ssdp_location(&text)
                    .and_then(|loc| {
                        // Extract scheme://host:port from LOCATION URL
                        let no_scheme = loc
                            .strip_prefix("http://")
                            .or_else(|| loc.strip_prefix("https://"))?;
                        let hp = no_scheme.split('/').next()?;
                        let host = hp.split(':').next()?;
                        Some(format!("http://{}:8080", host))
                    })
                    .unwrap_or_else(|| format!("http://{}:8080", addr.ip()));

                if let Ok(base) = normalize_ccapi_base_url(&candidate) {
                    if !seen_bases.insert(base.clone()) {
                        continue;
                    }
                    // Verify CCAPI responds
                    let root_url = format!("{}/ccapi", base);
                    if let Ok(resp) = agent.get(&root_url).call() {
                        if let Ok(root_json) = resp.into_json::<Value>() {
                            let endpoints = resolve_ccapi_endpoints(&base, &root_json);
                            let mut model = format!("Canon CCAPI ({})", base);
                            if let Some(info_url) = endpoints.get("deviceinformation") {
                                if let Ok(ir) = agent.get(info_url).call() {
                                    if let Ok(ij) = ir.into_json::<Value>() {
                                        if let Some(pn) =
                                            ij.get("productname").and_then(|v| v.as_str())
                                        {
                                            model = pn.to_string();
                                        }
                                    }
                                }
                            }
                            found.push(TetherCameraDevice {
                                id: format!("ccapi:{}", base),
                                name: model,
                                manufacturer: "Canon".into(),
                                transport: TetherTransport::CanonCcapi,
                                endpoint: base,
                                controllable: true,
                                hint: None,
                            });
                        }
                    }
                }
            }
            Err(_) => break,
        }
    }
    found
}

fn discover_gphoto2_cameras() -> Vec<TetherCameraDevice> {
    let mut found = Vec::new();
    let Ok(output) = Command::new(resolve_gphoto2_binary())
        .arg("--auto-detect")
        .output()
    else {
        return found;
    };
    if !output.status.success() {
        return found;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines().skip(2) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(usb_idx) = trimmed.rfind("usb:") {
            let model = trimmed[..usb_idx].trim();
            let port = trimmed[usb_idx..].trim();
            if !model.is_empty() && !port.is_empty() {
                let mfg = model.split_whitespace().next().unwrap_or("Camera").to_string();
                found.push(TetherCameraDevice {
                    id: format!("gphoto2:{}", port),
                    name: model.to_string(),
                    manufacturer: mfg,
                    transport: TetherTransport::Gphoto2Usb,
                    endpoint: port.to_string(),
                    controllable: true,
                    hint: None,
                });
            }
        }
    }
    found
}

#[cfg(target_os = "windows")]
fn discover_windows_usb_cameras() -> Vec<TetherCameraDevice> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let mut found = Vec::new();
    let ps = concat!(
        "$devs = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue | ",
        "Where-Object { $_.Status -eq 'OK' -and ($_.PNPClass -in @('Image','WPD','Camera') -or $_.Name -match 'Canon|EOS|Sony|ILCE|Nikon|Fujifilm|LUMIX|OM-1|Olympus|Leica|Hasselblad') }; ",
        "$devs | Select-Object Name, Manufacturer, PNPDeviceID | ConvertTo-Json -Compress"
    );
    let Ok(output) = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return found;
    };
    if !output.status.success() {
        return found;
    }
    let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if raw.is_empty() {
        return found;
    }
    let parsed: Result<Value, _> = serde_json::from_str(&raw);
    let items: Vec<Value> = match parsed {
        Ok(Value::Array(arr)) => arr,
        Ok(obj @ Value::Object(_)) => vec![obj],
        _ => return found,
    };

    for item in items {
        let name = item
            .get("Name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();
        let mfg = item
            .get("Manufacturer")
            .and_then(|v| v.as_str())
            .unwrap_or("Camera")
            .trim();
        let pnp_id = item
            .get("PNPDeviceID")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim();

        let lower = name.to_lowercase();
        // Exclude integrated laptop webcams & phones unless matching dedicated camera makers
        let is_webcam = lower.contains("webcam")
            || lower.contains("integrated")
            || lower.contains("ir camera")
            || lower.contains("hd user facing")
            || lower.contains("facetime")
            || lower.contains("droidcam")
            || lower.contains("obs virtual");
        let is_camera_brand = lower.contains("canon")
            || lower.contains("eos")
            || lower.contains("powershot")
            || lower.contains("sony")
            || lower.contains("ilce")
            || lower.contains("nikon")
            || lower.contains("fujifilm")
            || lower.contains("x-t")
            || lower.contains("x-h")
            || lower.contains("lumix")
            || lower.contains("olympus")
            || lower.contains("leica")
            || lower.contains("hasselblad")
            || lower.contains("pentax")
            || lower.contains("ricoh");
        if name.is_empty() || is_webcam || !is_camera_brand {
            continue;
        }
        let is_canon = lower.contains("canon") || lower.contains("eos") || lower.contains("powershot");
        found.push(TetherCameraDevice {
            id: format!("usb:{}", pnp_id),
            name: name.to_string(),
            manufacturer: if mfg.is_empty() {
                "Camera".into()
            } else {
                mfg.to_string()
            },
            transport: TetherTransport::UsbDetected,
            endpoint: pnp_id.to_string(),
            controllable: false,
            hint: Some(if is_canon {
                "Detected via USB. Enable Camera Control API (CCAPI) over Wi-Fi/USB-IP or use EOS Utility + Watch Folder."
                    .into()
            } else {
                "Detected via USB. Install gphoto2 for direct USB shutter control, or tether into your Shoot Folder with Watch Folder."
                    .into()
            }),
        });
    }
    found
}

#[cfg(not(target_os = "windows"))]
fn discover_windows_usb_cameras() -> Vec<TetherCameraDevice> {
    Vec::new()
}

pub fn discover_cameras() -> Vec<TetherCameraDevice> {
    let mut devices = ssdp_discover_ccapi();

    #[cfg(windows)]
    {
        let wpd = crate::wpd_ptp::discover_wpd_cameras();
        devices.extend(wpd);
    }

    let gphoto = discover_gphoto2_cameras();
    for dev in gphoto {
        let already = devices
            .iter()
            .any(|d| d.controllable && d.name.eq_ignore_ascii_case(&dev.name));
        if !already {
            devices.push(dev);
        }
    }

    let usb = discover_windows_usb_cameras();
    for dev in usb {
        // Don't duplicate if WPD or gphoto2 already exposed a controllable handle for the same model
        let already = devices.iter().any(|d| {
            d.controllable && d.name.eq_ignore_ascii_case(&dev.name)
        });
        if !already {
            devices.push(dev);
        }
    }
    devices
}

impl TetherManager {
    pub fn connect(
        &self,
        transport: TetherTransport,
        endpoint: &str,
    ) -> Result<TetherCameraState, String> {
        match transport {
            TetherTransport::CanonCcapi => {
                let base_url = normalize_ccapi_base_url(endpoint)?;
                let agent = http_agent();
                let root_url = format!("{}/ccapi", base_url);
                let resp = agent
                    .get(&root_url)
                    .call()
                    .map_err(|e| format!("Could not reach Canon CCAPI at {}: {}", root_url, e))?;
                let root_json: Value = resp
                    .into_json()
                    .map_err(|e| format!("Invalid CCAPI root JSON: {}", e))?;
                let endpoints = resolve_ccapi_endpoints(&base_url, &root_json);
                if endpoints.is_empty() {
                    return Err("Endpoint responded, but no CCAPI capabilities were found".into());
                }

                let mut product_name = format!("Canon Camera ({})", base_url);
                let mut manufacturer = "Canon".to_string();
                let mut firmware = None;
                if let Some(info_url) = endpoints.get("deviceinformation") {
                    if let Ok(r) = agent.get(info_url).call() {
                        if let Ok(v) = r.into_json::<Value>() {
                            if let Some(pn) = v.get("productname").and_then(|x| x.as_str()) {
                                product_name = pn.to_string();
                            }
                            if let Some(mf) = v.get("manufacturer").and_then(|x| x.as_str()) {
                                manufacturer = mf.to_string();
                            }
                            if let Some(fw) = v.get("firmwareversion").and_then(|x| x.as_str()) {
                                firmware = Some(fw.to_string());
                            }
                        }
                    }
                }

                let device = TetherCameraDevice {
                    id: format!("ccapi:{}", base_url),
                    name: product_name,
                    manufacturer,
                    transport: TetherTransport::CanonCcapi,
                    endpoint: base_url.clone(),
                    controllable: true,
                    hint: None,
                };

                {
                    let mut guard = self.session.lock().map_err(|e| e.to_string())?;
                    *guard = Some(ActiveSession::Ccapi {
                        base_url,
                        device,
                        firmware,
                        endpoints,
                        live_view_active: false,
                    });
                }

                self.get_state()
            }
            TetherTransport::WpdUsb => {
                #[cfg(windows)]
                {
                    let _ = self.disconnect();
                    let (handle, state) =
                        crate::wpd_ptp::WpdCameraHandle::connect(endpoint.trim().to_string())?;
                    {
                        let mut guard = self.session.lock().map_err(|e| e.to_string())?;
                        *guard = Some(ActiveSession::Wpd {
                            handle: Arc::new(handle),
                        });
                    }
                    Ok(state)
                }
                #[cfg(not(windows))]
                {
                    Err("Windows WPD USB-PTP is only available on Windows".into())
                }
            }
            TetherTransport::Gphoto2Usb => {
                let port = endpoint.trim().to_string();
                let out = Command::new(resolve_gphoto2_binary())
                    .args(["--port", &port, "--summary"])
                    .output()
                    .map_err(|e| format!("Failed to invoke gphoto2: {}", e))?;
                if !out.status.success() {
                    return Err(format!(
                        "gphoto2 failed to connect on {}: {}",
                        port,
                        format_gphoto2_error(&String::from_utf8_lossy(&out.stderr))
                    ));
                }
                let summary = String::from_utf8_lossy(&out.stdout);
                let model = summary
                    .lines()
                    .find_map(|l| l.strip_prefix("Model:").map(|s| s.trim().to_string()))
                    .unwrap_or_else(|| format!("USB Camera ({})", port));
                let mfg = summary
                    .lines()
                    .find_map(|l| l.strip_prefix("Manufacturer:").map(|s| s.trim().to_string()))
                    .unwrap_or_else(|| "Camera".into());

                let initial_files: HashSet<String> = list_gphoto2_camera_files(&port)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|(idx, name)| format!("{idx}:{name}"))
                    .collect();

                let device = TetherCameraDevice {
                    id: format!("gphoto2:{}", port),
                    name: model,
                    manufacturer: mfg,
                    transport: TetherTransport::Gphoto2Usb,
                    endpoint: port.clone(),
                    controllable: true,
                    hint: Some("USB-PTP via system gphoto2 CLI".into()),
                };
                {
                    let mut guard = self.session.lock().map_err(|e| e.to_string())?;
                    *guard = Some(ActiveSession::Gphoto2 {
                        port,
                        device,
                        live_view_active: false,
                        known_files: Arc::new(Mutex::new(initial_files)),
                    });
                }
                self.get_state()
            }
            TetherTransport::UsbDetected => Err(
                "This USB camera was detected without an active control transport. Enable Canon CCAPI (Wi-Fi/USB-IP) or install gphoto2 for direct USB camera control."
                    .into(),
            ),
        }
    }

    pub fn disconnect(&self) -> Result<(), String> {
        let prev = {
            let mut guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.take()
        };
        match prev {
            Some(ActiveSession::Ccapi {
                endpoints,
                live_view_active: true,
                ..
            }) => {
                if let Some(lv_url) = endpoints.get("shooting/liveview") {
                    let _ = http_agent_short()
                        .post(lv_url)
                        .send_json(serde_json::json!({ "liveviewsize": "off" }));
                }
            }
            #[cfg(windows)]
            Some(ActiveSession::Wpd { handle }) => {
                handle.shutdown();
            }
            _ => {}
        }
        Ok(())
    }

    pub fn get_state(&self) -> Result<TetherCameraState, String> {
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Ok(TetherCameraState {
                connected: false,
                device: None,
                firmware: None,
                lens: None,
                battery_level: None,
                battery_quality: None,
                shots_remaining: None,
                live_view_active: false,
                live_view_zoom: 1,
                settings: TetherCameraSettings::default(),
            });
        };

        match active {
            ActiveSession::Ccapi {
                device,
                firmware,
                endpoints,
                live_view_active,
                ..
            } => {
                let agent = http_agent();
                let mut battery_level = None;
                let mut battery_quality = None;
                if let Some(bat_url) = endpoints.get("devicestatus/battery") {
                    if let Ok(r) = agent.get(bat_url).call() {
                        if let Ok(v) = r.into_json::<Value>() {
                            battery_level =
                                v.get("level").and_then(|x| x.as_str()).map(|s| s.to_string());
                            battery_quality =
                                v.get("quality").and_then(|x| x.as_str()).map(|s| s.to_string());
                        }
                    }
                }

                let mut lens = None;
                if let Some(lens_url) = endpoints.get("devicestatus/lens") {
                    if let Ok(r) = agent.get(lens_url).call() {
                        if let Ok(v) = r.into_json::<Value>() {
                            lens = v.get("name").and_then(|x| x.as_str()).map(|s| s.to_string());
                        }
                    }
                }

                let mut shots_remaining = None;
                if let Some(st_url) = endpoints.get("devicestatus/storage") {
                    if let Ok(r) = agent.get(st_url).call() {
                        if let Ok(v) = r.into_json::<Value>() {
                            if let Some(list) = v.get("storagelist").and_then(|x| x.as_array()) {
                                shots_remaining = list
                                    .first()
                                    .and_then(|s| s.get("recordableimages"))
                                    .and_then(|x| x.as_u64());
                            }
                        }
                    }
                }

                let mut settings = TetherCameraSettings::default();
                if let Some(set_url) = endpoints.get("shooting/settings") {
                    if let Ok(r) = agent.get(set_url).call() {
                        if let Ok(v) = r.into_json::<Value>() {
                            settings = parse_ccapi_settings(&v);
                        }
                    }
                }

                Ok(TetherCameraState {
                    connected: true,
                    device: Some(device),
                    firmware,
                    lens,
                    battery_level,
                    battery_quality,
                    shots_remaining,
                    live_view_active,
                    live_view_zoom: 1,
                    settings,
                })
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => handle.get_state(),
            ActiveSession::Gphoto2 {
                port,
                device,
                live_view_active,
                ..
            } => {
                let read_cfg = |key: &str| -> Option<TetherSettingControl> {
                    let out = Command::new(resolve_gphoto2_binary())
                        .args(["--port", &port, "--get-config", key])
                        .output()
                        .ok()?;
                    if !out.status.success() {
                        return None;
                    }
                    let txt = String::from_utf8_lossy(&out.stdout);
                    let mut value = String::new();
                    let mut ability = Vec::new();
                    for line in txt.lines() {
                        if let Some(rest) = line.strip_prefix("Current:") {
                            value = rest.trim().to_string();
                        } else if let Some(rest) = line.strip_prefix("Choice:") {
                            let parts: Vec<&str> = rest.trim().splitn(2, ' ').collect();
                            if parts.len() == 2 {
                                ability.push(parts[1].trim().to_string());
                            }
                        }
                    }
                    if value.is_empty() && ability.is_empty() {
                        None
                    } else {
                        let writable = ability.len() > 1;
                        Some(TetherSettingControl {
                            value,
                            ability,
                            writable,
                        })
                    }
                };

                let settings = TetherCameraSettings {
                    shooting_mode: read_cfg("autoexposuremode"),
                    av: read_cfg("aperture").or_else(|| read_cfg("f-number")),
                    tv: read_cfg("shutterspeed"),
                    iso: read_cfg("iso"),
                    exposure: read_cfg("exposurecompensation"),
                    wb: read_cfg("whitebalance"),
                    color_temp: read_cfg("colortemperature"),
                    drive: read_cfg("drivemode"),
                    metering: read_cfg("meteringmode"),
                    picture_style: read_cfg("picturestyle"),
                    quality: read_cfg("imageformat"),
                };
                let battery_level = read_cfg("batterylevel").map(|c| c.value);

                Ok(TetherCameraState {
                    connected: true,
                    device: Some(device),
                    firmware: None,
                    lens: None,
                    battery_level,
                    battery_quality: None,
                    shots_remaining: None,
                    live_view_active,
                    live_view_zoom: 1,
                    settings,
                })
            }
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<TetherCameraState, String> {
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Err("No camera connected".into());
        };

        match active {
            ActiveSession::Ccapi { endpoints, .. } => {
                let agent = http_agent();
                if key == "quality" {
                    let url = endpoints
                        .get("shooting/settings/stillimagequality")
                        .ok_or_else(|| "Camera does not support image quality setting".to_string())?;
                    let mut parts = value.split('|');
                    let raw = parts.next().unwrap_or("raw");
                    let jpeg = parts.next().unwrap_or("none");
                    agent
                        .put(url)
                        .send_json(serde_json::json!({
                            "value": { "raw": raw, "jpeg": jpeg }
                        }))
                        .map_err(|e| format!("Failed to update quality: {}", e))?;
                } else if key == "colorTemp" {
                    if let Some(wb_url) = endpoints.get("shooting/settings/wb") {
                        let _ = agent
                            .put(wb_url)
                            .send_json(serde_json::json!({ "value": "colortemp" }));
                    }
                    let url = endpoints
                        .get("shooting/settings/colortemperature")
                        .ok_or_else(|| "Camera does not expose color temperature".to_string())?;
                    let kelvin = value
                        .trim()
                        .trim_end_matches(['K', 'k'])
                        .parse::<i64>()
                        .map_err(|_| format!("Invalid Kelvin value: {}", value))?;
                    agent
                        .put(url)
                        .send_json(serde_json::json!({ "value": kelvin }))
                        .map_err(|e| format!("Failed to set colorTemp={}: {}", kelvin, e))?;
                } else {
                    let logical = match key {
                        "shootingMode" => "shooting/settings/shootingmodedial",
                        "av" => "shooting/settings/av",
                        "tv" => "shooting/settings/tv",
                        "iso" => "shooting/settings/iso",
                        "exposure" => "shooting/settings/exposure",
                        "wb" => "shooting/settings/wb",
                        "drive" => "shooting/settings/drive",
                        "metering" => "shooting/settings/metering",
                        "pictureStyle" => "shooting/settings/picturestyle",
                        _ => return Err(format!("Unsupported camera setting: {}", key)),
                    };
                    let url = endpoints
                        .get(logical)
                        .ok_or_else(|| format!("Camera does not expose {}", logical))?;
                    agent
                        .put(url)
                        .send_json(serde_json::json!({ "value": value }))
                        .map_err(|e| format!("Failed to set {}={}: {}", key, value, e))?;
                }
                self.get_state()
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => {
                handle.set_setting(key.to_string(), value.to_string())
            }
            ActiveSession::Gphoto2 { port, .. } => {
                let gp_key = match key {
                    "shootingMode" => "autoexposuremode",
                    "av" => "aperture",
                    "tv" => "shutterspeed",
                    "iso" => "iso",
                    "exposure" => "exposurecompensation",
                    "wb" => "whitebalance",
                    "colorTemp" => "colortemperature",
                    "drive" => "drivemode",
                    "metering" => "meteringmode",
                    "pictureStyle" => "picturestyle",
                    "quality" => "imageformat",
                    _ => return Err(format!("Unsupported camera setting: {}", key)),
                };
                let arg = format!("{}={}", gp_key, value);
                let out = Command::new(resolve_gphoto2_binary())
                    .args(["--port", &port, "--set-config-value", &arg])
                    .output()
                    .map_err(|e| format!("gphoto2 error: {}", e))?;
                if !out.status.success() {
                    return Err(format_gphoto2_error(&String::from_utf8_lossy(&out.stderr)));
                }
                self.get_state()
            }
        }
    }

    pub fn trigger_af(&self) -> Result<(), String> {
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Err("No camera connected".into());
        };
        match active {
            ActiveSession::Ccapi { endpoints, .. } => {
                if let Some(af_url) = endpoints.get("shooting/control/af") {
                    let _ = http_agent()
                        .post(af_url)
                        .send_json(serde_json::json!({ "action": "start" }));
                    std::thread::sleep(Duration::from_millis(350));
                    let _ = http_agent()
                        .post(af_url)
                        .send_json(serde_json::json!({ "action": "stop" }));
                    return Ok(());
                }
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => {
                return handle.trigger_af();
            }
            ActiveSession::Gphoto2 { .. } => {}
        }
        Ok(())
    }

    pub fn focus_at(&self, nx: f32, ny: f32) -> Result<(), String> {
        let nx = nx.clamp(0.02, 0.98);
        let ny = ny.clamp(0.02, 0.98);
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Err("No camera connected".into());
        };
        match active {
            ActiveSession::Ccapi { endpoints, .. } => {
                if let Some(af_url) = endpoints.get("shooting/control/touchaf") {
                    // Canon CCAPI touchaf expects pixel coords on a 6720x4480 / sensor grid or 960x640
                    let x = (nx * 960.0).round() as u32;
                    let y = (ny * 640.0).round() as u32;
                    let _ = http_agent()
                        .post(af_url)
                        .send_json(serde_json::json!({ "x": x, "y": y }));
                }
                self.trigger_af()
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => handle.focus_at(nx, ny),
            ActiveSession::Gphoto2 { .. } => Ok(()),
        }
    }

    #[allow(unused_variables)]
    pub fn set_liveview_zoom(&self, zoom: u8, nx: Option<f32>, ny: Option<f32>) -> Result<u8, String> {
        let clamped = match zoom {
            0..=2 => 1,
            3..=7 => 5,
            _ => 10,
        };
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Err("No camera connected".into());
        };
        match active {
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => handle.set_liveview_zoom(clamped, nx, ny),
            _ => Ok(1),
        }
    }

    pub fn toggle_liveview(&self, enabled: bool) -> Result<bool, String> {
        let mut guard = self.session.lock().map_err(|e| e.to_string())?;
        let Some(active) = guard.as_mut() else {
            return Err("No camera connected".into());
        };
        match active {
            ActiveSession::Ccapi {
                endpoints,
                live_view_active,
                ..
            } => {
                let url = endpoints
                    .get("shooting/liveview")
                    .ok_or_else(|| "Camera does not support Live View over CCAPI".to_string())?;
                let body = if enabled {
                    serde_json::json!({ "liveviewsize": "medium", "cameradisplay": "on" })
                } else {
                    serde_json::json!({ "liveviewsize": "off" })
                };
                http_agent()
                    .post(url)
                    .send_json(body)
                    .map_err(|e| format!("Failed to toggle Live View: {}", e))?;
                *live_view_active = enabled;
                Ok(*live_view_active)
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => {
                let handle = Arc::clone(handle);
                drop(guard);
                handle.toggle_liveview(enabled)
            }
            ActiveSession::Gphoto2 {
                live_view_active, ..
            } => {
                *live_view_active = enabled;
                Ok(*live_view_active)
            }
        }
    }

    pub fn fetch_liveview_frame(&self) -> Result<Vec<u8>, String> {
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Err("No camera connected".into());
        };
        match active {
            ActiveSession::Ccapi {
                endpoints,
                live_view_active,
                ..
            } => {
                if !live_view_active {
                    return Err("Live View is off".into());
                }
                let url = endpoints
                    .get("shooting/liveview/flip")
                    .ok_or_else(|| "Camera does not expose liveview/flip".to_string())?;
                let resp = http_agent_short()
                    .get(url)
                    .call()
                    .map_err(|e| format!("Live View frame error: {}", e))?;
                let mut bytes = Vec::with_capacity(96 * 1024);
                resp.into_reader()
                    .take(8 * 1024 * 1024)
                    .read_to_end(&mut bytes)
                    .map_err(|e| format!("Failed reading Live View frame: {}", e))?;
                Ok(bytes)
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => handle.liveview_frame(),
            ActiveSession::Gphoto2 {
                port,
                live_view_active,
                ..
            } => {
                if !live_view_active {
                    return Err("Live View is off".into());
                }
                let out = Command::new(resolve_gphoto2_binary())
                    .args(["--port", &port, "--capture-preview", "--stdout"])
                    .output()
                    .map_err(|e| format!("gphoto2 preview error: {}", e))?;
                if !out.status.success() || out.stdout.is_empty() {
                    return Err(format_gphoto2_error(&String::from_utf8_lossy(&out.stderr)));
                }
                Ok(out.stdout)
            }
        }
    }

    pub fn capture_shot(
        &self,
        download_folder: Option<&Path>,
        auto_af: bool,
    ) -> Result<TetherCaptureResult, String> {
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        let Some(active) = session else {
            return Err("No camera connected".into());
        };

        match active {
            ActiveSession::Ccapi {
                base_url,
                endpoints,
                ..
            } => {
                let agent = http_agent();
                // Drain stale event queue before shutter press so we only download newly captured files
                if let Some(poll_url) = endpoints.get("event/polling") {
                    let _ = http_agent_short()
                        .get(&format!("{}?continue=off", poll_url))
                        .call();
                }

                let shutter_url = endpoints
                    .get("shooting/control/shutterbutton")
                    .ok_or_else(|| "Camera does not expose shutterbutton endpoint".to_string())?;
                agent
                    .post(shutter_url)
                    .send_json(serde_json::json!({ "af": auto_af }))
                    .map_err(|e| format!("Shutter capture failed: {}", e))?;

                let Some(folder) = download_folder else {
                    return Ok(TetherCaptureResult {
                        saved_files: Vec::new(),
                        message: "Shutter triggered (open a Shoot Folder to auto-download RAW/JPEG)"
                            .into(),
                    });
                };

                // Poll up to 6s for addedcontents URLs and download them into the authorized Shoot Folder
                let mut saved = Vec::new();
                if let Some(poll_url) = endpoints.get("event/polling") {
                    let deadline = Instant::now() + Duration::from_secs(6);
                    while Instant::now() < deadline {
                        if let Ok(r) = http_agent_short()
                            .get(&format!("{}?continue=off", poll_url))
                            .call()
                        {
                            if let Ok(v) = r.into_json::<Value>() {
                                if let Some(added) =
                                    v.get("addedcontents").and_then(|x| x.as_array())
                                {
                                    for item in added {
                                        if let Some(content_path) = item.as_str() {
                                            if let Ok(meta) = download_ccapi_content(
                                                &agent,
                                                &base_url,
                                                content_path,
                                                folder,
                                            ) {
                                                saved.push(meta);
                                            }
                                        }
                                    }
                                    if !saved.is_empty() {
                                        break;
                                    }
                                }
                            }
                        }
                        std::thread::sleep(Duration::from_millis(250));
                    }
                }

                let msg = if saved.is_empty() {
                    "Captured on camera card".into()
                } else {
                    format!("Captured & downloaded {} file(s)", saved.len())
                };
                Ok(TetherCaptureResult {
                    saved_files: saved,
                    message: msg,
                })
            }
            #[cfg(windows)]
            ActiveSession::Wpd { handle } => handle.capture(
                download_folder.map(|p| p.to_string_lossy().to_string()),
                auto_af,
            ),
            ActiveSession::Gphoto2 {
                port, known_files, ..
            } => {
                let Some(folder) = download_folder else {
                    let out = Command::new(resolve_gphoto2_binary())
                        .args(["--port", &port, "--capture-image"])
                        .output()
                        .map_err(|e| format!("gphoto2 capture error: {}", e))?;
                    if !out.status.success() {
                        return Err(format_gphoto2_error(&String::from_utf8_lossy(&out.stderr)));
                    }
                    return Ok(TetherCaptureResult {
                        saved_files: Vec::new(),
                        message: "Captured on camera card".into(),
                    });
                };

                let before: std::collections::HashSet<String> = fs::read_dir(folder)
                    .ok()
                    .into_iter()
                    .flatten()
                    .filter_map(|e| e.ok())
                    .map(|e| e.file_name().to_string_lossy().to_string())
                    .collect();

                let out = Command::new(resolve_gphoto2_binary())
                    .current_dir(folder)
                    .args([
                        "--port",
                        &port,
                        "--capture-image-and-download",
                        "--keep",
                        "--filename",
                        "%Y%m%d_%H%M%S_%n.%C",
                    ])
                    .output()
                    .map_err(|e| format!("gphoto2 capture error: {}", e))?;
                if !out.status.success() {
                    return Err(format_gphoto2_error(&String::from_utf8_lossy(&out.stderr)));
                }

                // Refresh known file list so physical-shutter polling skips this shot
                if let Some(latest) = list_gphoto2_camera_files(&port) {
                    if let Ok(mut kf) = known_files.lock() {
                        for (idx, name) in latest {
                            kf.insert(format!("{idx}:{name}"));
                        }
                    }
                }

                let mut saved = Vec::new();
                if let Ok(entries) = fs::read_dir(folder) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if !before.contains(&name) {
                            if let Ok(meta) = saved_file_meta(&entry.path()) {
                                saved.push(meta);
                            }
                        }
                    }
                }
                Ok(TetherCaptureResult {
                    message: format!("Captured & downloaded {} file(s)", saved.len()),
                    saved_files: saved,
                })
            }
        }
    }

    /// Polls CCAPI `/event/polling` for frames triggered directly from the physical camera shutter button.
    pub fn poll_new_shots(&self, download_folder: &Path) -> Result<Vec<TetherSavedFile>, String> {
        let session = {
            let guard = self.session.lock().map_err(|e| e.to_string())?;
            guard.clone()
        };
        match session {
            #[cfg(windows)]
            Some(ActiveSession::Wpd { handle }) => {
                return handle.poll_new_shots(download_folder.to_string_lossy().to_string());
            }
            Some(ActiveSession::Ccapi {
                base_url,
                endpoints,
                ..
            }) => {
                let Some(poll_url) = endpoints.get("event/polling") else {
                    return Ok(Vec::new());
                };
                let agent = http_agent_short();
                let Ok(resp) = agent.get(&format!("{}?continue=off", poll_url)).call() else {
                    return Ok(Vec::new());
                };
                let Ok(json) = resp.into_json::<Value>() else {
                    return Ok(Vec::new());
                };
                let mut saved = Vec::new();
                if let Some(added) = json.get("addedcontents").and_then(|x| x.as_array()) {
                    let dl_agent = http_agent();
                    for item in added {
                        if let Some(content_path) = item.as_str() {
                            if let Ok(meta) = download_ccapi_content(
                                &dl_agent,
                                &base_url,
                                content_path,
                                download_folder,
                            ) {
                                saved.push(meta);
                            }
                        }
                    }
                }
                Ok(saved)
            }
            Some(ActiveSession::Gphoto2 {
                port,
                known_files,
                live_view_active,
                ..
            }) => {
                if live_view_active {
                    return Ok(Vec::new());
                }
                let Some(current) = list_gphoto2_camera_files(&port) else {
                    return Ok(Vec::new());
                };
                let mut new_indices = Vec::new();
                if let Ok(mut kf) = known_files.lock() {
                    for (idx, name) in current {
                        let key = format!("{idx}:{name}");
                        if kf.insert(key) {
                            new_indices.push(idx);
                        }
                    }
                }
                if new_indices.is_empty() {
                    return Ok(Vec::new());
                }
                let before: HashSet<String> = fs::read_dir(download_folder)
                    .ok()
                    .into_iter()
                    .flatten()
                    .filter_map(|e| e.ok())
                    .map(|e| e.file_name().to_string_lossy().to_string())
                    .collect();
                let range_arg = new_indices
                    .iter()
                    .map(|i| i.to_string())
                    .collect::<Vec<_>>()
                    .join(",");
                let out = Command::new(resolve_gphoto2_binary())
                    .current_dir(download_folder)
                    .args([
                        "--port",
                        &port,
                        "--get-file",
                        &range_arg,
                        "--skip-existing",
                    ])
                    .output();
                if let Ok(res) = out {
                    if res.status.success() {
                        let mut saved = Vec::new();
                        if let Ok(entries) = fs::read_dir(download_folder) {
                            for entry in entries.flatten() {
                                let name = entry.file_name().to_string_lossy().to_string();
                                if !before.contains(&name) {
                                    if let Ok(meta) = saved_file_meta(&entry.path()) {
                                        saved.push(meta);
                                    }
                                }
                            }
                        }
                        return Ok(saved);
                    }
                }
                Ok(Vec::new())
            }
            _ => Ok(Vec::new()),
        }
    }
}

fn download_ccapi_content(
    agent: &ureq::Agent,
    base_url: &str,
    content_path: &str,
    folder: &Path,
) -> Result<TetherSavedFile, String> {
    let url = if content_path.starts_with("http://") || content_path.starts_with("https://") {
        content_path.to_string()
    } else {
        format!("{}{}", base_url, content_path)
    };
    let raw_name = content_path
        .rsplit('/')
        .next()
        .unwrap_or("IMG_TETHER.JPG")
        .split('?')
        .next()
        .unwrap_or("IMG_TETHER.JPG");
    // Sanitize filename to prevent path traversal
    let safe_name: String = raw_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '.')
        .collect();
    let filename = if safe_name.is_empty() || safe_name.starts_with('.') {
        "IMG_TETHER.JPG".to_string()
    } else {
        safe_name
    };

    let dest = folder.join(&filename);
    let resp = agent
        .get(&url)
        .call()
        .map_err(|e| format!("Failed downloading {}: {}", filename, e))?;
    let mut bytes = Vec::new();
    resp.into_reader()
        .take(200 * 1024 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Failed reading {}: {}", filename, e))?;
    fs::write(&dest, &bytes).map_err(|e| format!("Failed writing {}: {}", dest.display(), e))?;
    saved_file_meta(&dest)
}

fn saved_file_meta(path: &Path) -> Result<TetherSavedFile, String> {
    let md = fs::metadata(path).map_err(|e| e.to_string())?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "shot.jpg".into());
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "cr3" => "image/x-canon-cr3",
        "cr2" => "image/x-canon-cr2",
        "arw" => "image/x-sony-arw",
        "nef" => "image/x-nikon-nef",
        "raf" => "image/x-fuji-raf",
        "dng" => "image/x-adobe-dng",
        _ => "application/octet-stream",
    }
    .to_string();
    let last_modified_ms = md
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(TetherSavedFile {
        path: path.to_string_lossy().to_string(),
        name,
        mime,
        size: md.len(),
        last_modified_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_local_ccapi_urls_and_blocks_public_hosts() {
        assert_eq!(
            normalize_ccapi_base_url("192.168.1.2").unwrap(),
            "http://192.168.1.2:8080"
        );
        assert_eq!(
            normalize_ccapi_base_url("http://192.168.0.42:8080/ccapi/ver100").unwrap(),
            "http://192.168.0.42:8080"
        );
        assert_eq!(
            normalize_ccapi_base_url("127.0.0.1:8080").unwrap(),
            "http://127.0.0.1:8080"
        );
        assert!(normalize_ccapi_base_url("https://example.com").is_err());
        assert!(normalize_ccapi_base_url("8.8.8.8:8080").is_err());
    }

    #[test]
    fn resolves_newest_ccapi_versions_and_parses_settings() {
        let root = serde_json::json!({
            "ver100": [
                { "path": "/ccapi/ver100/shooting/settings/av" },
                { "path": "/ccapi/ver100/shooting/control/shutterbutton" }
            ],
            "ver110": [
                { "path": "/ccapi/ver110/shooting/settings/av" }
            ]
        });
        let map = resolve_ccapi_endpoints("http://192.168.1.2:8080", &root);
        assert_eq!(
            map.get("shooting/settings/av").map(String::as_str),
            Some("http://192.168.1.2:8080/ccapi/ver110/shooting/settings/av")
        );
        assert_eq!(
            map.get("shooting/control/shutterbutton").map(String::as_str),
            Some("http://192.168.1.2:8080/ccapi/ver100/shooting/control/shutterbutton")
        );

        let settings_json = serde_json::json!({
            "av": { "value": "f2.8", "ability": ["f1.4", "f2.0", "f2.8", "f4.0"] },
            "tv": { "value": "1/250", "ability": ["1/125", "1/250", "1/500"] },
            "iso": { "value": "400", "ability": ["auto", "100", "200", "400"] },
            "stillimagequality": {
                "value": { "raw": "raw", "jpeg": "large_fine" },
                "ability": { "raw": ["raw", "craw", "none"], "jpeg": ["large_fine", "none"] }
            }
        });
        let parsed = parse_ccapi_settings(&settings_json);
        assert_eq!(parsed.av.unwrap().value, "f2.8");
        assert_eq!(parsed.tv.unwrap().value, "1/250");
        assert_eq!(parsed.iso.unwrap().value, "400");
        assert_eq!(parsed.quality.unwrap().value, "RAW (raw) + JPEG (large_fine)");
    }

    #[test]
    fn parses_ssdp_location_header() {
        let pkt = "HTTP/1.1 200 OK\r\nST: urn:schemas-canon-com:service:ICPO-CameraControlAPIService:1\r\nLOCATION: http://192.168.1.55:49152/upnp/CameraDevDesc.xml\r\n\r\n";
        assert_eq!(
            parse_ssdp_location(pkt).as_deref(),
            Some("http://192.168.1.55:49152/upnp/CameraDevDesc.xml")
        );
    }
}


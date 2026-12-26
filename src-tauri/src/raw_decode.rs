use image::{DynamicImage, ImageFormat, RgbImage};
use rawler::decoders::{Orientation, RawDecodeParams, RawMetadata};
use rawler::imgop::develop::{Intermediate, ProcessingStep, RawDevelop};
use rawler::rawimage::RawImage;
use rawler::rawsource::RawSource;
use serde::Serialize;
use std::io::Cursor;
use std::path::Path;

pub const RAW_EXTENSIONS: &[&str] = &[
    "cr3", "cr2", "crw", "nef", "nrw", "arw", "srf", "sr2", "raf", "orf", "rw2", "dng", "pef",
    "srw", "x3f", "3fr", "iiq", "mrw", "dcr", "kdc", "erf", "mef", "mos", "rwl",
];

pub fn is_raw_extension(ext: &str) -> bool {
    RAW_EXTENSIONS
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(ext))
}

pub fn infer_raw_mime(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "cr3" => Some("image/x-canon-cr3"),
        "cr2" => Some("image/x-canon-cr2"),
        "crw" => Some("image/x-canon-crw"),
        "nef" | "nrw" => Some("image/x-nikon-nef"),
        "arw" | "srf" | "sr2" => Some("image/x-sony-arw"),
        "raf" => Some("image/x-fuji-raf"),
        "orf" => Some("image/x-olympus-orf"),
        "rw2" | "rwl" => Some("image/x-panasonic-rw2"),
        "dng" => Some("image/x-adobe-dng"),
        "pef" => Some("image/x-pentax-pef"),
        "srw" => Some("image/x-samsung-srw"),
        "x3f" => Some("image/x-sigma-x3f"),
        "3fr" => Some("image/x-hasselblad-3fr"),
        "iiq" => Some("image/x-phaseone-iiq"),
        "mrw" => Some("image/x-minolta-mrw"),
        "dcr" | "kdc" => Some("image/x-kodak-dcr"),
        "erf" => Some("image/x-epson-erf"),
        "mef" => Some("image/x-mamiya-mef"),
        "mos" => Some("image/x-leaf-mos"),
        _ => None,
    }
}

fn format_badge(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_uppercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "RAW".to_string())
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RawExifPayload {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub make: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lens: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub iso: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shutter_sec: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aperture: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focal_length_mm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub captured_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orientation: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub raw_height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewHeaderMeta {
    exif: RawExifPayload,
    thumb_mime: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LinearDecodeHeaderMeta {
    exif: RawExifPayload,
    full_width: u32,
    full_height: u32,
    width: u32,
    height: u32,
    preview_byte_len: usize,
}

fn non_empty(s: &str) -> Option<String> {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn build_exif_payload(
    path: &Path,
    md: Option<&RawMetadata>,
    raw_img: Option<&RawImage>,
    width: Option<u32>,
    height: Option<u32>,
) -> RawExifPayload {
    let mut out = RawExifPayload {
        format: Some(format_badge(path)),
        raw_width: width,
        raw_height: height,
        ..Default::default()
    };

    if let Some(m) = md {
        out.make = non_empty(&m.make);
        out.model = non_empty(&m.model);
        if let Some(lens) = &m.lens {
            if !lens.lens_model.trim().is_empty() {
                out.lens = Some(lens.lens_model.trim().to_string());
            }
        }
        if out.lens.is_none() {
            if let Some(lm) = &m.exif.lens_model {
                out.lens = non_empty(lm);
            }
        }
        out.iso = m
            .exif
            .iso_speed
            .or_else(|| m.exif.iso_speed_ratings.map(|v| v as u32))
            .or(m.exif.recommended_exposure_index);
        if let Some(exp) = &m.exif.exposure_time {
            if exp.d > 0 {
                let sec = exp.n as f64 / exp.d as f64;
                if sec.is_finite() && sec > 0.0 {
                    out.shutter_sec = Some(sec);
                }
            }
        }
        if let Some(fnm) = &m.exif.fnumber {
            if fnm.d > 0 {
                let ap = fnm.n as f64 / fnm.d as f64;
                if ap.is_finite() && ap > 0.0 {
                    out.aperture = Some((ap * 10.0).round() / 10.0);
                }
            }
        }
        if let Some(fl) = &m.exif.focal_length {
            if fl.d > 0 {
                let mm = fl.n as f64 / fl.d as f64;
                if mm.is_finite() && mm > 0.0 {
                    out.focal_length_mm = Some((mm * 10.0).round() / 10.0);
                }
            }
        }
        out.captured_at = m
            .exif
            .date_time_original
            .as_deref()
            .and_then(non_empty)
            .or_else(|| m.exif.create_date.as_deref().and_then(non_empty));
        out.orientation = m.exif.orientation;
    }

    if let Some(img) = raw_img {
        if out.make.is_none() {
            out.make = non_empty(&img.clean_make).or_else(|| non_empty(&img.make));
        }
        if out.model.is_none() {
            out.model = non_empty(&img.clean_model).or_else(|| non_empty(&img.model));
        }
        if out.orientation.is_none() {
            let orient = img.orientation.to_u16();
            if orient > 0 {
                out.orientation = Some(orient);
            }
        }
    }

    out
}

/// Convert IEEE-754 float32 to IEEE-754 binary16 (half-float), preserving > 1.0 HDR headroom.
pub fn f32_to_f16(val: f32) -> u16 {
    if !val.is_finite() {
        return if val.is_nan() { 0 } else if val.is_sign_negative() { 0xfc00 } else { 0x7c00 };
    }
    let clamped = val.clamp(0.0, 65504.0);
    let bits = clamped.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exp = ((bits >> 23) & 0xff) as i32;
    let mant = bits & 0x007f_ffff;

    if exp == 0 {
        return sign;
    }
    let half_exp = exp - 127 + 15;
    if half_exp >= 31 {
        return sign | 0x7bff;
    }
    if half_exp <= 0 {
        if half_exp < -10 {
            return sign;
        }
        let m = (mant | 0x0080_0000) >> (1 - half_exp + 13);
        return sign | (m as u16);
    }
    let half_mant = (mant + 0x0000_1000) >> 13;
    if half_mant >= 0x0400 {
        return sign | (((half_exp + 1) as u16) << 10);
    }
    sign | ((half_exp as u16) << 10) | (half_mant as u16)
}

pub fn pack_binary_packet(meta_json: &[u8], payload: &[u8]) -> Vec<u8> {
    let mut packet = Vec::with_capacity(4 + meta_json.len() + payload.len());
    packet.extend_from_slice(&(meta_json.len() as u32).to_le_bytes());
    packet.extend_from_slice(meta_json);
    packet.extend_from_slice(payload);
    packet
}

fn linear_to_srgb_u8(v: f32) -> u8 {
    let c = v.clamp(0.0, 1.0);
    let s = if c <= 0.0031308 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    };
    (s.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

fn apply_orientation_dynamic(img: DynamicImage, orientation: Option<u16>) -> DynamicImage {
    match orientation.unwrap_or(1) {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

pub fn apply_orientation_rgb_f32(
    pixels: &[[f32; 3]],
    w: usize,
    h: usize,
    orientation: Orientation,
) -> (Vec<[f32; 3]>, usize, usize) {
    match orientation {
        Orientation::Normal | Orientation::Unknown => (pixels.to_vec(), w, h),
        Orientation::HorizontalFlip => {
            let mut out = vec![[0.0; 3]; w * h];
            for y in 0..h {
                for x in 0..w {
                    out[y * w + (w - 1 - x)] = pixels[y * w + x];
                }
            }
            (out, w, h)
        }
        Orientation::VerticalFlip => {
            let mut out = vec![[0.0; 3]; w * h];
            for y in 0..h {
                for x in 0..w {
                    out[(h - 1 - y) * w + x] = pixels[y * w + x];
                }
            }
            (out, w, h)
        }
        Orientation::Rotate180 => {
            let mut out = vec![[0.0; 3]; w * h];
            for y in 0..h {
                for x in 0..w {
                    out[(h - 1 - y) * w + (w - 1 - x)] = pixels[y * w + x];
                }
            }
            (out, w, h)
        }
        Orientation::Rotate90 => {
            let (nw, nh) = (h, w);
            let mut out = vec![[0.0; 3]; nw * nh];
            for y in 0..h {
                for x in 0..w {
                    let nx = h - 1 - y;
                    let ny = x;
                    out[ny * nw + nx] = pixels[y * w + x];
                }
            }
            (out, nw, nh)
        }
        Orientation::Rotate270 => {
            let (nw, nh) = (h, w);
            let mut out = vec![[0.0; 3]; nw * nh];
            for y in 0..h {
                for x in 0..w {
                    let nx = y;
                    let ny = w - 1 - x;
                    out[ny * nw + nx] = pixels[y * w + x];
                }
            }
            (out, nw, nh)
        }
        Orientation::Transpose => {
            let (nw, nh) = (h, w);
            let mut out = vec![[0.0; 3]; nw * nh];
            for y in 0..h {
                for x in 0..w {
                    out[x * nw + y] = pixels[y * w + x];
                }
            }
            (out, nw, nh)
        }
        Orientation::Transverse => {
            let (nw, nh) = (h, w);
            let mut out = vec![[0.0; 3]; nw * nh];
            for y in 0..h {
                for x in 0..w {
                    let nx = h - 1 - y;
                    let ny = w - 1 - x;
                    out[ny * nw + nx] = pixels[y * w + x];
                }
            }
            (out, nw, nh)
        }
    }
}

pub fn resize_linear_rgb_box(
    pixels: &[[f32; 3]],
    src_w: usize,
    src_h: usize,
    max_edge: u32,
) -> (Vec<[f32; 3]>, usize, usize) {
    let max_dim = src_w.max(src_h);
    if max_edge == 0 || max_dim <= max_edge as usize || src_w == 0 || src_h == 0 {
        return (pixels.to_vec(), src_w, src_h);
    }
    let scale = (max_edge as f64) / (max_dim as f64);
    let dst_w = ((src_w as f64 * scale).round() as usize).max(1);
    let dst_h = ((src_h as f64 * scale).round() as usize).max(1);
    let x_ratio = (src_w as f64) / (dst_w as f64);
    let y_ratio = (src_h as f64) / (dst_h as f64);

    let mut out = vec![[0.0f32; 3]; dst_w * dst_h];
    for dy in 0..dst_h {
        let sy0 = ((dy as f64) * y_ratio).floor() as usize;
        let sy1 = ((((dy + 1) as f64) * y_ratio).ceil() as usize).clamp(sy0 + 1, src_h);
        for dx in 0..dst_w {
            let sx0 = ((dx as f64) * x_ratio).floor() as usize;
            let sx1 = ((((dx + 1) as f64) * x_ratio).ceil() as usize).clamp(sx0 + 1, src_w);
            let mut acc = [0.0f32; 3];
            let mut count = 0u32;
            for sy in sy0..sy1 {
                let row = sy * src_w;
                for sx in sx0..sx1 {
                    let p = pixels[row + sx];
                    acc[0] += p[0];
                    acc[1] += p[1];
                    acc[2] += p[2];
                    count += 1;
                }
            }
            let inv = if count > 0 { 1.0 / (count as f32) } else { 1.0 };
            out[dy * dst_w + dx] = [acc[0] * inv, acc[1] * inv, acc[2] * inv];
        }
    }
    (out, dst_w, dst_h)
}

fn encode_dynamic_jpeg(img: &DynamicImage, max_edge: u32) -> Result<Vec<u8>, String> {
    let resized = if max_edge > 0 && (img.width() > max_edge || img.height() > max_edge) {
        img.thumbnail(max_edge, max_edge)
    } else {
        img.clone()
    };
    let rgb = resized.to_rgb8();
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(rgb)
        .write_to(&mut buf, ImageFormat::Jpeg)
        .map_err(|e| format!("Failed to encode RAW preview JPEG: {e}"))?;
    Ok(buf.into_inner())
}

fn encode_linear_preview_jpeg(
    pixels: &[[f32; 3]],
    w: usize,
    h: usize,
    max_edge: u32,
) -> Result<Vec<u8>, String> {
    let (small, sw, sh) = resize_linear_rgb_box(pixels, w, h, max_edge);
    let mut raw_rgb = Vec::with_capacity(sw * sh * 3);
    for p in &small {
        raw_rgb.push(linear_to_srgb_u8(p[0]));
        raw_rgb.push(linear_to_srgb_u8(p[1]));
        raw_rgb.push(linear_to_srgb_u8(p[2]));
    }
    let rgb_img = RgbImage::from_raw(sw as u32, sh as u32, raw_rgb)
        .ok_or_else(|| "Failed to construct RAW preview RGB buffer".to_string())?;
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(rgb_img)
        .write_to(&mut buf, ImageFormat::Jpeg)
        .map_err(|e| format!("Failed to encode RAW preview JPEG: {e}"))?;
    Ok(buf.into_inner())
}

fn extract_linear_rgb(intermediate: Intermediate) -> (Vec<[f32; 3]>, usize, usize) {
    match intermediate {
        Intermediate::Monochrome(pix) => {
            let dim = pix.dim();
            let rgb = pix.data.into_iter().map(|v| [v, v, v]).collect();
            (rgb, dim.w, dim.h)
        }
        Intermediate::ThreeColor(pix) => {
            let dim = pix.dim();
            (pix.data, dim.w, dim.h)
        }
        Intermediate::FourColor(pix) => {
            let dim = pix.dim();
            let rgb = pix.data.into_iter().map(|p| [p[0], p[1], p[2]]).collect();
            (rgb, dim.w, dim.h)
        }
    }
}

/// Fast embedded JPEG preview + EXIF metadata extraction (~5-20ms per RAW shot).
pub fn extract_preview_packet(path: &Path, max_edge: u32) -> Result<Vec<u8>, String> {
    let raw_source = RawSource::new(path)
        .map_err(|e| format!("Failed to open RAW {}: {e}", path.display()))?;
    let decoder = rawler::get_decoder(&raw_source)
        .map_err(|e| format!("Unsupported RAW {}: {e}", path.display()))?;
    let params = RawDecodeParams::default();

    let md = decoder.raw_metadata(&raw_source, &params).ok();
    let mut exif = build_exif_payload(path, md.as_ref(), None, None, None);

    // Prefer preview_image -> full_image -> thumbnail_image for crisp filmstrip thumbnails
    let embedded = decoder
        .preview_image(&raw_source, &params)
        .ok()
        .flatten()
        .or_else(|| decoder.full_image(&raw_source, &params).ok().flatten())
        .or_else(|| decoder.thumbnail_image(&raw_source, &params).ok().flatten());

    let thumb_bytes = if let Some(img) = embedded {
        let oriented = apply_orientation_dynamic(img, exif.orientation);
        encode_dynamic_jpeg(&oriented, max_edge.max(128))?
    } else {
        // Rare RAWs without an embedded JPEG fallback to fast linear develop
        let raw_img = decoder
            .raw_image(&raw_source, &params, false)
            .map_err(|e| format!("Failed to decode RAW preview {}: {e}", path.display()))?;
        exif = build_exif_payload(
            path,
            md.as_ref(),
            Some(&raw_img),
            Some(raw_img.width as u32),
            Some(raw_img.height as u32),
        );
        let dev = RawDevelop::new_with(&[
            ProcessingStep::Rescale,
            ProcessingStep::Demosaic,
            ProcessingStep::FujiRotate,
            ProcessingStep::CropActiveArea,
            ProcessingStep::WhiteBalance,
            ProcessingStep::Calibrate,
            ProcessingStep::CropDefault,
        ]);
        let inter = dev
            .develop_intermediate(&raw_img)
            .map_err(|e| format!("RAW develop preview failed: {e}"))?;
        let (rgb, w, h) = extract_linear_rgb(inter);
        let (oriented, ow, oh) = apply_orientation_rgb_f32(&rgb, w, h, raw_img.orientation);
        encode_linear_preview_jpeg(&oriented, ow, oh, max_edge.max(128))?
    };

    let header = PreviewHeaderMeta {
        exif,
        thumb_mime: "image/jpeg".to_string(),
    };
    let meta_json =
        serde_json::to_vec(&header).map_err(|e| format!("Failed to serialize preview meta: {e}"))?;
    Ok(pack_binary_packet(&meta_json, &thumb_bytes))
}

/// Full linear 14-bit sensor decode -> demosaic -> camera color matrix (no sRGB gamma) ->
/// EXIF orientation -> optional area box downscale -> RGBA16F half-float packet.
pub fn decode_linear_packet(path: &Path, max_edge: u32) -> Result<Vec<u8>, String> {
    let raw_source = RawSource::new(path)
        .map_err(|e| format!("Failed to open RAW {}: {e}", path.display()))?;
    let decoder = rawler::get_decoder(&raw_source)
        .map_err(|e| format!("Unsupported RAW {}: {e}", path.display()))?;
    let params = RawDecodeParams::default();

    let md = decoder.raw_metadata(&raw_source, &params).ok();
    let raw_img = decoder
        .raw_image(&raw_source, &params, false)
        .map_err(|e| format!("Failed to decode RAW sensor data {}: {e}", path.display()))?;

    let dev = RawDevelop::new_with(&[
        ProcessingStep::Rescale,
        ProcessingStep::Demosaic,
        ProcessingStep::FujiRotate,
        ProcessingStep::CropActiveArea,
        ProcessingStep::WhiteBalance,
        ProcessingStep::Calibrate,
        ProcessingStep::CropDefault,
    ]);
    let inter = dev
        .develop_intermediate(&raw_img)
        .map_err(|e| format!("Failed to develop RAW sensor data: {e}"))?;

    let (rgb_raw, raw_w, raw_h) = extract_linear_rgb(inter);
    let orient = if raw_img.orientation != Orientation::Unknown {
        raw_img.orientation
    } else if let Some(o) = md.as_ref().and_then(|m| m.exif.orientation) {
        Orientation::from_u16(o)
    } else {
        Orientation::Normal
    };
    let (oriented, full_w, full_h) = apply_orientation_rgb_f32(&rgb_raw, raw_w, raw_h, orient);
    let (working, w, h) = resize_linear_rgb_box(&oriented, full_w, full_h, max_edge);

    // Compact sRGB preview JPEG for layer thumbnails & .imagelab sidecar preview fallback
    let preview_jpeg = encode_linear_preview_jpeg(&working, w, h, 720)?;

    // Pack linear RGBA16F (little-endian u16, alpha = 1.0 = 0x3c00)
    let half_one: u16 = 0x3c00;
    let mut payload = Vec::with_capacity(preview_jpeg.len() + w * h * 8);
    payload.extend_from_slice(&preview_jpeg);
    for p in &working {
        payload.extend_from_slice(&f32_to_f16(p[0]).to_le_bytes());
        payload.extend_from_slice(&f32_to_f16(p[1]).to_le_bytes());
        payload.extend_from_slice(&f32_to_f16(p[2]).to_le_bytes());
        payload.extend_from_slice(&half_one.to_le_bytes());
    }

    let exif = build_exif_payload(
        path,
        md.as_ref(),
        Some(&raw_img),
        Some(full_w as u32),
        Some(full_h as u32),
    );
    let header = LinearDecodeHeaderMeta {
        exif,
        full_width: full_w as u32,
        full_height: full_h as u32,
        width: w as u32,
        height: h as u32,
        preview_byte_len: preview_jpeg.len(),
    };
    let meta_json = serde_json::to_vec(&header)
        .map_err(|e| format!("Failed to serialize RAW decode meta: {e}"))?;

    Ok(pack_binary_packet(&meta_json, &payload))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_camera_raw_extensions_and_mimes() {
        for ext in ["cr3", "CR3", "arw", "NEF", "raf", "dng", "orf", "rw2", "3fr", "iiq"] {
            assert!(is_raw_extension(ext), "expected {ext} to be recognized as RAW");
            assert!(infer_raw_mime(ext).is_some(), "expected mime for {ext}");
        }
        assert!(!is_raw_extension("jpg"));
        assert!(!is_raw_extension("png"));
        assert!(!is_raw_extension("psd"));
        assert!(infer_raw_mime("png").is_none());
    }

    #[test]
    fn encodes_ieee754_half_floats_with_hdr_headroom() {
        assert_eq!(f32_to_f16(0.0), 0x0000);
        assert_eq!(f32_to_f16(1.0), 0x3c00);
        assert_eq!(f32_to_f16(0.5), 0x3800);
        assert_eq!(f32_to_f16(2.0), 0x4000);
        assert_eq!(f32_to_f16(4.0), 0x4400);
        assert_eq!(f32_to_f16(-0.5), 0x0000);
    }

    #[test]
    fn rotates_and_box_resizes_linear_buffers() {
        // 2x1 image: [red, blue]
        let src = vec![[1.0, 0.0, 0.0], [0.0, 0.0, 1.0]];
        let (rot, rw, rh) = apply_orientation_rgb_f32(&src, 2, 1, Orientation::Rotate90);
        assert_eq!((rw, rh), (1, 2));
        assert_eq!(rot[0], [1.0, 0.0, 0.0]);
        assert_eq!(rot[1], [0.0, 0.0, 1.0]);

        // 4x2 -> max_edge 2 => 2x1 averaging pairs
        let grid = vec![
            [1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 2.0, 0.0], [0.0, 2.0, 0.0],
            [1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 2.0, 0.0], [0.0, 2.0, 0.0],
        ];
        let (small, sw, sh) = resize_linear_rgb_box(&grid, 4, 2, 2);
        assert_eq!((sw, sh), (2, 1));
        assert!((small[0][0] - 1.0).abs() < 1e-5);
        assert!((small[1][1] - 2.0).abs() < 1e-5);
    }

    #[test]
    fn packs_binary_ipc_header_correctly() {
        let meta = br#"{"width":2}"#;
        let body = [1u8, 2, 3, 4];
        let pkt = pack_binary_packet(meta, &body);
        let len = u32::from_le_bytes([pkt[0], pkt[1], pkt[2], pkt[3]]) as usize;
        assert_eq!(len, meta.len());
        assert_eq!(&pkt[4..4 + len], meta);
        assert_eq!(&pkt[4 + len..], &body);
    }
}


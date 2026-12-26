// Native Windows WPD USB-PTP & Canon EOS 0x91xx Tethering Driver
// ---------------------------------------------------------------
// Zero Zadig driver swaps, zero proprietary Canon/Nikon/Sony SDK DLLs, 100% MIT-0 Rust.
// Uses Microsoft's built-in Windows Portable Devices (WPD) MTP/PTP Vendor Extension pass-through
// (`IPortableDevice::SendCommand` + `WPD_COMMAND_MTP_EXT_*`) to talk directly to plugged-in USB
// cameras using standard ISO 15740 PTP and Canon EOS `0x91xx` remote-shooting opcodes.

#![cfg(windows)]

use crate::tether::{
    TetherCameraDevice, TetherCameraSettings, TetherCameraState, TetherCaptureResult,
    TetherSavedFile, TetherSettingControl, TetherTransport,
};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};
use windows::core::{PCWSTR, PROPVARIANT, PWSTR};
use windows::Win32::Devices::PortableDevices::{
    IPortableDevice, IPortableDeviceManager, IPortableDevicePropVariantCollection,
    IPortableDeviceValues, PortableDeviceFTM, PortableDeviceManager,
    PortableDevicePropVariantCollection, PortableDeviceValues,
    WPD_CLIENT_MAJOR_VERSION, WPD_CLIENT_MINOR_VERSION, WPD_CLIENT_NAME, WPD_CLIENT_REVISION,
    WPD_COMMAND_MTP_EXT_END_DATA_TRANSFER,
    WPD_COMMAND_MTP_EXT_EXECUTE_COMMAND_WITHOUT_DATA_PHASE,
    WPD_COMMAND_MTP_EXT_EXECUTE_COMMAND_WITH_DATA_TO_READ,
    WPD_COMMAND_MTP_EXT_EXECUTE_COMMAND_WITH_DATA_TO_WRITE, WPD_COMMAND_MTP_EXT_READ_DATA,
    WPD_COMMAND_MTP_EXT_WRITE_DATA, WPD_PROPERTY_COMMON_COMMAND_CATEGORY,
    WPD_PROPERTY_COMMON_COMMAND_ID, WPD_PROPERTY_COMMON_HRESULT,
    WPD_PROPERTY_MTP_EXT_OPERATION_CODE, WPD_PROPERTY_MTP_EXT_OPERATION_PARAMS,
    WPD_PROPERTY_MTP_EXT_RESPONSE_CODE, WPD_PROPERTY_MTP_EXT_TRANSFER_CONTEXT,
    WPD_PROPERTY_MTP_EXT_TRANSFER_DATA, WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_READ,
    WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_TO_READ,
    WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_TO_WRITE,
    WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_WRITTEN, WPD_PROPERTY_MTP_EXT_TRANSFER_TOTAL_DATA_SIZE,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
    COINIT_MULTITHREADED,
};
use windows::Win32::UI::Shell::PropertiesSystem::PROPERTYKEY;

// Standard ISO 15740 PTP Operation & Response Codes
const PTP_OC_GET_DEVICE_INFO: u32 = 0x1001;
const PTP_OC_GET_OBJECT_INFO: u32 = 0x1008;
const PTP_OC_GET_OBJECT: u32 = 0x1009;
const PTP_OC_INITIATE_CAPTURE: u32 = 0x100E;
const PTP_RC_OK: u32 = 0x2001;
const PTP_RC_DEVICE_BUSY: u32 = 0x2019;

// Canon EOS Vendor-Specific PTP Operation Codes
const EOS_OC_GET_PARTIAL_OBJECT: u32 = 0x9107;
const EOS_OC_REMOTE_RELEASE: u32 = 0x910F;
const EOS_OC_SET_DEVICE_PROP_VALUE_EX: u32 = 0x9110;
const EOS_OC_SET_REMOTE_MODE: u32 = 0x9114;
const EOS_OC_SET_EVENT_MODE: u32 = 0x9115;
const EOS_OC_GET_EVENT: u32 = 0x9116;
const EOS_OC_TRANSFER_COMPLETE: u32 = 0x9117;
const EOS_OC_PC_HDD_CAPACITY: u32 = 0x911A;
const EOS_OC_REMOTE_RELEASE_ON: u32 = 0x9128;
const EOS_OC_REMOTE_RELEASE_OFF: u32 = 0x9129;
const EOS_OC_GET_VIEWFINDER_DATA: u32 = 0x9153;
const EOS_OC_ZOOM: u32 = 0x9158;
const EOS_OC_ZOOM_POSITION: u32 = 0x9159;
const EOS_OC_TOUCH_AF_POSITION: u32 = 0x915B;

// Canon EOS Event Codes (inside 0x9116 GetEvent TLV stream)
const EOS_EC_OBJECT_ADDED_EX: u32 = 0xC181;
const EOS_EC_REQUEST_OBJECT_TRANSFER: u32 = 0xC186;
const EOS_EC_PROP_VALUE_CHANGED: u32 = 0xC189;
const EOS_EC_AVAIL_LIST_CHANGED: u32 = 0xC18A;
const EOS_EC_OBJECT_ADDED_EX64: u32 = 0xC1A7;

// Canon EOS Device Property Codes
const EOS_DPC_APERTURE: u32 = 0xD101;
const EOS_DPC_SHUTTER: u32 = 0xD102;
const EOS_DPC_ISO: u32 = 0xD103;
const EOS_DPC_EXPOSURE_COMP: u32 = 0xD104;
const EOS_DPC_SHOOTING_MODE: u32 = 0xD105;
const EOS_DPC_DRIVE_MODE: u32 = 0xD106;
const EOS_DPC_METERING_MODE: u32 = 0xD107;
const EOS_DPC_BATTERY_LEVEL: u32 = 0xD108;
const EOS_DPC_WHITE_BALANCE: u32 = 0xD109;
const EOS_DPC_COLOR_TEMP: u32 = 0xD10A;
const EOS_DPC_PICTURE_STYLE: u32 = 0xD110;
const EOS_DPC_AVAILABLE_SHOTS: u32 = 0xD11B;
const EOS_DPC_CAPTURE_DEST: u32 = 0xD11C;
const EOS_DPC_SHOOTING_MODE_DIAL: u32 = 0xD138;
const EOS_DPC_EVF_OUTPUT_DEVICE: u32 = 0xD1B0;

const CAMERA_BRAND_HINTS: &[&str] = &[
    "canon",
    "eos",
    "nikon",
    "sony",
    "ilce",
    "fujifilm",
    "fuji",
    "olympus",
    "om system",
    "panasonic",
    "lumix",
    "leica",
    "pentax",
    "ricoh",
    "hasselblad",
    "phase one",
    "sigma",
    "camera",
];

fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

unsafe fn pwstr_to_string_and_free(ptr: PWSTR) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let s = ptr.to_string().unwrap_or_default();
    CoTaskMemFree(Some(ptr.0 as *const _));
    s
}

struct ComGuard {
    initialized: bool,
}

impl ComGuard {
    fn new() -> Self {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        Self {
            initialized: hr.is_ok(),
        }
    }
}

impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.initialized {
            unsafe { CoUninitialize() };
        }
    }
}

fn read_wpd_device_string(
    mgr: &IPortableDeviceManager,
    device_id: PCWSTR,
    kind: u8,
) -> Option<String> {
    unsafe {
        let mut len: u32 = 0;
        let hr = match kind {
            0 => mgr.GetDeviceFriendlyName(device_id, PWSTR::null(), &mut len),
            1 => mgr.GetDeviceManufacturer(device_id, PWSTR::null(), &mut len),
            _ => mgr.GetDeviceDescription(device_id, PWSTR::null(), &mut len),
        };
        if hr.is_err() || len == 0 {
            return None;
        }
        let mut buf = vec![0u16; len as usize];
        let hr2 = match kind {
            0 => mgr.GetDeviceFriendlyName(device_id, PWSTR(buf.as_mut_ptr()), &mut len),
            1 => mgr.GetDeviceManufacturer(device_id, PWSTR(buf.as_mut_ptr()), &mut len),
            _ => mgr.GetDeviceDescription(device_id, PWSTR(buf.as_mut_ptr()), &mut len),
        };
        if hr2.is_err() {
            return None;
        }
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let text = String::from_utf16_lossy(&buf[..end]).trim().to_string();
        if text.is_empty() {
            None
        } else {
            Some(text)
        }
    }
}

/// Discovers USB cameras exposed through Windows Portable Devices (WPD / MTP / PTP).
/// Zero Zadig driver replacement required — works with the built-in Windows inbox driver.
pub fn discover_wpd_cameras() -> Vec<TetherCameraDevice> {
    let _com = ComGuard::new();
    let mgr: IPortableDeviceManager = match unsafe {
        CoCreateInstance(&PortableDeviceManager, None, CLSCTX_INPROC_SERVER)
    } {
        Ok(m) => m,
        Err(_) => return Vec::new(),
    };

    unsafe {
        let _ = mgr.RefreshDeviceList();
    }

    let mut count: u32 = 0;
    if unsafe { mgr.GetDevices(std::ptr::null_mut(), &mut count) }.is_err() || count == 0 {
        return Vec::new();
    }

    let mut raw_ids: Vec<PWSTR> = vec![PWSTR::null(); count as usize];
    if unsafe { mgr.GetDevices(raw_ids.as_mut_ptr(), &mut count) }.is_err() {
        return Vec::new();
    }

    let mut out = Vec::new();
    for raw in raw_ids.into_iter().take(count as usize) {
        if raw.is_null() {
            continue;
        }
        let pcw = PCWSTR(raw.0);
        let friendly = read_wpd_device_string(&mgr, pcw, 0);
        let manufacturer = read_wpd_device_string(&mgr, pcw, 1);
        let description = read_wpd_device_string(&mgr, pcw, 2);
        let dev_id = unsafe { pwstr_to_string_and_free(raw) };
        if dev_id.is_empty() {
            continue;
        }

        let name = friendly
            .or(description)
            .unwrap_or_else(|| "USB Camera".to_string());
        let mfr = manufacturer.unwrap_or_else(|| "Camera".to_string());
        let combined = format!("{} {} {}", name, mfr, dev_id).to_lowercase();

        let is_camera = CAMERA_BRAND_HINTS.iter().any(|h| combined.contains(h))
            || combined.contains("vid_04a9")
            || combined.contains("vid_04b0")
            || combined.contains("vid_054c")
            || combined.contains("vid_04cb");
        if !is_camera {
            continue;
        }

        out.push(TetherCameraDevice {
            id: format!("wpd:{}", dev_id),
            name,
            manufacturer: mfr,
            transport: TetherTransport::WpdUsb,
            endpoint: dev_id,
            controllable: true,
            hint: Some("Native Windows USB-PTP tether (zero drivers required)".to_string()),
        });
    }
    out
}

fn create_client_info() -> Result<IPortableDeviceValues, String> {
    unsafe {
        let info: IPortableDeviceValues =
            CoCreateInstance(&PortableDeviceValues, None, CLSCTX_INPROC_SERVER)
                .map_err(|e| format!("WPD client info init failed: {}", e))?;
        let app_name = to_wide_null("ImageLab");
        let _ = info.SetStringValue(&WPD_CLIENT_NAME, PCWSTR(app_name.as_ptr()));
        let _ = info.SetUnsignedIntegerValue(&WPD_CLIENT_MAJOR_VERSION, 1);
        let _ = info.SetUnsignedIntegerValue(&WPD_CLIENT_MINOR_VERSION, 0);
        let _ = info.SetUnsignedIntegerValue(&WPD_CLIENT_REVISION, 0);
        Ok(info)
    }
}

fn new_command_values(cmd: &PROPERTYKEY) -> Result<IPortableDeviceValues, String> {
    unsafe {
        let vals: IPortableDeviceValues =
            CoCreateInstance(&PortableDeviceValues, None, CLSCTX_INPROC_SERVER)
                .map_err(|e| format!("WPD values init failed: {}", e))?;
        vals.SetGuidValue(&WPD_PROPERTY_COMMON_COMMAND_CATEGORY, &cmd.fmtid)
            .map_err(|e| format!("WPD set category failed: {}", e))?;
        vals.SetUnsignedIntegerValue(&WPD_PROPERTY_COMMON_COMMAND_ID, cmd.pid)
            .map_err(|e| format!("WPD set cmd id failed: {}", e))?;
        Ok(vals)
    }
}

fn pack_u32_params(params: &[u32]) -> Result<IPortableDevicePropVariantCollection, String> {
    unsafe {
        let col: IPortableDevicePropVariantCollection = CoCreateInstance(
            &PortableDevicePropVariantCollection,
            None,
            CLSCTX_INPROC_SERVER,
        )
        .map_err(|e| format!("WPD param collection failed: {}", e))?;
        for &p in params {
            let pv = PROPVARIANT::from(p);
            col.Add(&pv)
                .map_err(|e| format!("WPD add param failed: {}", e))?;
        }
        Ok(col)
    }
}

fn check_wpd_command_hr(results: &IPortableDeviceValues, label: &str) -> Result<(), String> {
    unsafe {
        if let Ok(hr) = results.GetErrorValue(&WPD_PROPERTY_COMMON_HRESULT) {
            if hr.is_err() {
                return Err(format!("WPD {} failed: {:?}", label, hr));
            }
        }
    }
    Ok(())
}

fn wpd_send_no_data(
    device: &IPortableDevice,
    opcode: u32,
    op_params: &[u32],
) -> Result<u32, String> {
    unsafe {
        let cmd = new_command_values(&WPD_COMMAND_MTP_EXT_EXECUTE_COMMAND_WITHOUT_DATA_PHASE)?;
        cmd.SetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_OPERATION_CODE, opcode)
            .map_err(|e| format!("Set opcode 0x{:04X} failed: {}", opcode, e))?;
        let col = pack_u32_params(op_params)?;
        cmd.SetIPortableDevicePropVariantCollectionValue(&WPD_PROPERTY_MTP_EXT_OPERATION_PARAMS, &col)
            .map_err(|e| format!("Set params 0x{:04X} failed: {}", opcode, e))?;

        let results = device
            .SendCommand(0, &cmd)
            .map_err(|e| format!("SendCommand(0x{:04X}) failed: {}", opcode, e))?;
        check_wpd_command_hr(&results, &format!("0x{:04X}", opcode))?;
        let rc = results
            .GetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_RESPONSE_CODE)
            .unwrap_or(PTP_RC_OK);
        Ok(rc)
    }
}

/// Retries a no-data PTP command briefly when the camera returns PTP_RC_DEVICE_BUSY (0x2019).
fn wpd_send_no_data_retry(
    device: &IPortableDevice,
    opcode: u32,
    op_params: &[u32],
    max_attempts: usize,
) -> Result<u32, String> {
    let mut last_rc = PTP_RC_DEVICE_BUSY;
    for attempt in 0..max_attempts.max(1) {
        let rc = wpd_send_no_data(device, opcode, op_params)?;
        last_rc = rc;
        if rc != PTP_RC_DEVICE_BUSY {
            return Ok(rc);
        }
        if attempt + 1 < max_attempts {
            thread::sleep(Duration::from_millis(65));
        }
    }
    Ok(last_rc)
}

fn wpd_end_transfer(device: &IPortableDevice, context: &str) -> Result<u32, String> {
    unsafe {
        let cmd = new_command_values(&WPD_COMMAND_MTP_EXT_END_DATA_TRANSFER)?;
        let wide = to_wide_null(context);
        cmd.SetStringValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_CONTEXT, PCWSTR(wide.as_ptr()))
            .map_err(|e| format!("EndTransfer set context failed: {}", e))?;
        let results = device
            .SendCommand(0, &cmd)
            .map_err(|e| format!("EndTransfer failed: {}", e))?;
        check_wpd_command_hr(&results, "EndTransfer")?;
        let rc = results
            .GetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_RESPONSE_CODE)
            .unwrap_or(PTP_RC_OK);
        Ok(rc)
    }
}

fn wpd_send_read_data(
    device: &IPortableDevice,
    opcode: u32,
    op_params: &[u32],
) -> Result<(u32, Vec<u8>), String> {
    unsafe {
        let cmd = new_command_values(&WPD_COMMAND_MTP_EXT_EXECUTE_COMMAND_WITH_DATA_TO_READ)?;
        cmd.SetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_OPERATION_CODE, opcode)
            .map_err(|e| format!("Set opcode 0x{:04X} failed: {}", opcode, e))?;
        let col = pack_u32_params(op_params)?;
        cmd.SetIPortableDevicePropVariantCollectionValue(&WPD_PROPERTY_MTP_EXT_OPERATION_PARAMS, &col)
            .map_err(|e| format!("Set params 0x{:04X} failed: {}", opcode, e))?;

        let results = device
            .SendCommand(0, &cmd)
            .map_err(|e| format!("SendCommandRead(0x{:04X}) failed: {}", opcode, e))?;
        check_wpd_command_hr(&results, &format!("ReadInit 0x{:04X}", opcode))?;

        let ctx_ptr = results
            .GetStringValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_CONTEXT)
            .map_err(|e| format!("ReadInit missing transfer context: {}", e))?;
        let context = pwstr_to_string_and_free(ctx_ptr);

        let total_size: u64 = results
            .GetUnsignedLargeIntegerValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_TOTAL_DATA_SIZE)
            .or_else(|_| {
                results
                    .GetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_TOTAL_DATA_SIZE)
                    .map(|v| v as u64)
            })
            .unwrap_or(0);

        let unknown_total = total_size == 0 || total_size >= 0xFFFF_FFFF;
        let mut out = if !unknown_total && total_size <= 128 * 1024 * 1024 {
            Vec::with_capacity(total_size as usize)
        } else {
            Vec::new()
        };

        // Windows WpdMtp caps single READ_DATA calls (typically 256 KB); exceeding it fails
        // with E_INVALIDARG on unknown-total streams like Canon 0x9153 GetViewFinderData.
        let chunk_max: u32 = 256 * 1024;
        let scratch = vec![0u8; chunk_max as usize];
        let mut read_err: Option<String> = None;

        loop {
            let to_read = if unknown_total {
                chunk_max
            } else {
                let rem = total_size.saturating_sub(out.len() as u64);
                if rem == 0 {
                    break;
                }
                rem.min(chunk_max as u64) as u32
            };

            let read_cmd = match new_command_values(&WPD_COMMAND_MTP_EXT_READ_DATA) {
                Ok(v) => v,
                Err(e) => {
                    read_err = Some(e);
                    break;
                }
            };
            let wide = to_wide_null(&context);
            let _ = read_cmd
                .SetStringValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_CONTEXT, PCWSTR(wide.as_ptr()));
            let _ = read_cmd
                .SetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_TO_READ, to_read);
            let _ = read_cmd.SetBufferValue(
                &WPD_PROPERTY_MTP_EXT_TRANSFER_DATA,
                &scratch[..to_read as usize],
            );

            let read_res = match device.SendCommand(0, &read_cmd) {
                Ok(r) => r,
                Err(e) => {
                    read_err = Some(format!("ReadData 0x{:04X} failed: {}", opcode, e));
                    break;
                }
            };
            if let Err(e) = check_wpd_command_hr(&read_res, &format!("ReadData 0x{:04X}", opcode)) {
                read_err = Some(e);
                break;
            }

            let bytes_read = read_res
                .GetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_READ)
                .unwrap_or(0);

            let mut buf_ptr: *mut u8 = std::ptr::null_mut();
            let mut buf_len: u32 = 0;
            if read_res
                .GetBufferValue(
                    &WPD_PROPERTY_MTP_EXT_TRANSFER_DATA,
                    &mut buf_ptr,
                    &mut buf_len,
                )
                .is_ok()
                && !buf_ptr.is_null()
            {
                let copy_len = (bytes_read as usize).min(buf_len as usize);
                if copy_len > 0 {
                    let slice = std::slice::from_raw_parts(buf_ptr, copy_len);
                    out.extend_from_slice(slice);
                }
                CoTaskMemFree(Some(buf_ptr as *const _));
            }

            if bytes_read == 0 || (unknown_total && bytes_read < to_read) {
                break;
            }
            if out.len() > 150 * 1024 * 1024 {
                break;
            }
        }

        let end_rc = wpd_end_transfer(device, &context);
        if let Some(err) = read_err {
            return Err(err);
        }
        let rc = end_rc?;
        Ok((rc, out))
    }
}

fn wpd_send_write_data(
    device: &IPortableDevice,
    opcode: u32,
    op_params: &[u32],
    payload: &[u8],
) -> Result<u32, String> {
    unsafe {
        let cmd = new_command_values(&WPD_COMMAND_MTP_EXT_EXECUTE_COMMAND_WITH_DATA_TO_WRITE)?;
        cmd.SetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_OPERATION_CODE, opcode)
            .map_err(|e| format!("Set opcode 0x{:04X} failed: {}", opcode, e))?;
        let col = pack_u32_params(op_params)?;
        cmd.SetIPortableDevicePropVariantCollectionValue(&WPD_PROPERTY_MTP_EXT_OPERATION_PARAMS, &col)
            .map_err(|e| format!("Set params 0x{:04X} failed: {}", opcode, e))?;
        cmd.SetUnsignedLargeIntegerValue(
            &WPD_PROPERTY_MTP_EXT_TRANSFER_TOTAL_DATA_SIZE,
            payload.len() as u64,
        )
        .map_err(|e| format!("Set write total size failed: {}", e))?;

        let results = device
            .SendCommand(0, &cmd)
            .map_err(|e| format!("SendCommandWrite(0x{:04X}) failed: {}", opcode, e))?;
        check_wpd_command_hr(&results, &format!("WriteInit 0x{:04X}", opcode))?;

        let ctx_ptr = results
            .GetStringValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_CONTEXT)
            .map_err(|e| format!("WriteInit missing transfer context: {}", e))?;
        let context = pwstr_to_string_and_free(ctx_ptr);

        let mut offset = 0usize;
        let chunk_max = 64 * 1024usize;
        let mut write_err: Option<String> = None;

        while offset < payload.len() {
            let chunk = &payload[offset..(offset + chunk_max).min(payload.len())];
            let write_cmd = match new_command_values(&WPD_COMMAND_MTP_EXT_WRITE_DATA) {
                Ok(v) => v,
                Err(e) => {
                    write_err = Some(e);
                    break;
                }
            };
            let wide = to_wide_null(&context);
            let _ = write_cmd
                .SetStringValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_CONTEXT, PCWSTR(wide.as_ptr()));
            let _ = write_cmd.SetUnsignedIntegerValue(
                &WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_TO_WRITE,
                chunk.len() as u32,
            );
            let _ = write_cmd.SetBufferValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_DATA, chunk);

            let write_res = match device.SendCommand(0, &write_cmd) {
                Ok(r) => r,
                Err(e) => {
                    write_err = Some(format!("WriteData 0x{:04X} failed: {}", opcode, e));
                    break;
                }
            };
            if let Err(e) = check_wpd_command_hr(&write_res, &format!("WriteData 0x{:04X}", opcode)) {
                write_err = Some(e);
                break;
            }
            let written = write_res
                .GetUnsignedIntegerValue(&WPD_PROPERTY_MTP_EXT_TRANSFER_NUM_BYTES_WRITTEN)
                .unwrap_or(chunk.len() as u32) as usize;
            if written == 0 {
                break;
            }
            offset += written;
        }

        let end_rc = wpd_end_transfer(device, &context);
        if let Some(err) = write_err {
            return Err(err);
        }
        end_rc
    }
}

// =========================================================================
// PTP DeviceInfo & ObjectInfo Parsers
// =========================================================================

struct PtpDeviceInfo {
    manufacturer: String,
    model: String,
    firmware: String,
    ops: HashSet<u16>,
}

fn read_u16_le(buf: &[u8], off: &mut usize) -> Option<u16> {
    if *off + 2 > buf.len() {
        return None;
    }
    let v = u16::from_le_bytes([buf[*off], buf[*off + 1]]);
    *off += 2;
    Some(v)
}

fn read_u32_le(buf: &[u8], off: &mut usize) -> Option<u32> {
    if *off + 4 > buf.len() {
        return None;
    }
    let v = u32::from_le_bytes([buf[*off], buf[*off + 1], buf[*off + 2], buf[*off + 3]]);
    *off += 4;
    Some(v)
}

fn read_ptp_string(buf: &[u8], off: &mut usize) -> Option<String> {
    if *off >= buf.len() {
        return None;
    }
    let char_count = buf[*off] as usize;
    *off += 1;
    if char_count == 0 {
        return Some(String::new());
    }
    let byte_len = char_count * 2;
    if *off + byte_len > buf.len() {
        return None;
    }
    let mut u16s = Vec::with_capacity(char_count);
    for i in 0..char_count {
        let p = *off + i * 2;
        u16s.push(u16::from_le_bytes([buf[p], buf[p + 1]]));
    }
    *off += byte_len;
    while u16s.last() == Some(&0) {
        u16s.pop();
    }
    Some(String::from_utf16_lossy(&u16s).trim().to_string())
}

fn skip_u16_array(buf: &[u8], off: &mut usize) -> Option<Vec<u16>> {
    let count = read_u32_le(buf, off)? as usize;
    if count > 4096 || *off + count * 2 > buf.len() {
        return None;
    }
    let mut vals = Vec::with_capacity(count);
    for _ in 0..count {
        vals.push(read_u16_le(buf, off)?);
    }
    Some(vals)
}

fn parse_ptp_device_info(data: &[u8]) -> Option<PtpDeviceInfo> {
    let mut off = 0usize;
    let _std_ver = read_u16_le(data, &mut off)?;
    let _vendor_ext_id = read_u32_le(data, &mut off)?;
    let _vendor_ext_ver = read_u16_le(data, &mut off)?;
    let _vendor_ext_desc = read_ptp_string(data, &mut off)?;
    let _func_mode = read_u16_le(data, &mut off)?;
    let ops_vec = skip_u16_array(data, &mut off)?;
    let _events = skip_u16_array(data, &mut off)?;
    let _props = skip_u16_array(data, &mut off)?;
    let _capture_fmts = skip_u16_array(data, &mut off)?;
    let _image_fmts = skip_u16_array(data, &mut off)?;
    let manufacturer = read_ptp_string(data, &mut off).unwrap_or_default();
    let model = read_ptp_string(data, &mut off).unwrap_or_default();
    let firmware = read_ptp_string(data, &mut off).unwrap_or_default();
    Some(PtpDeviceInfo {
        manufacturer,
        model,
        firmware,
        ops: ops_vec.into_iter().collect(),
    })
}

fn parse_ptp_object_info_filename(data: &[u8]) -> Option<(String, u16, u32)> {
    if data.len() < 53 {
        return None;
    }
    let format = u16::from_le_bytes([data[4], data[5]]);
    let size = u32::from_le_bytes([data[8], data[9], data[10], data[11]]);
    let mut off = 52usize;
    let filename = read_ptp_string(data, &mut off)?;
    Some((filename, format, size))
}

// =========================================================================
// Canon EOS APEX Property Code Tables (Bidirectional)
// =========================================================================

const CANON_AV_TABLE: &[(u32, &str)] = &[
    (0x08, "f1.0"),
    (0x0B, "f1.1"),
    (0x0C, "f1.2"),
    (0x0D, "f1.2"),
    (0x10, "f1.4"),
    (0x13, "f1.6"),
    (0x14, "f1.8"),
    (0x15, "f1.8"),
    (0x18, "f2.0"),
    (0x1B, "f2.2"),
    (0x1C, "f2.5"),
    (0x1D, "f2.5"),
    (0x20, "f2.8"),
    (0x23, "f3.2"),
    (0x24, "f3.5"),
    (0x25, "f3.5"),
    (0x28, "f4.0"),
    (0x2B, "f4.5"),
    (0x2C, "f4.5"),
    (0x2D, "f5.0"),
    (0x30, "f5.6"),
    (0x33, "f6.3"),
    (0x34, "f6.7"),
    (0x35, "f7.1"),
    (0x38, "f8.0"),
    (0x3B, "f9.0"),
    (0x3C, "f9.5"),
    (0x3D, "f10"),
    (0x40, "f11"),
    (0x43, "f13"),
    (0x44, "f13"),
    (0x45, "f14"),
    (0x48, "f16"),
    (0x4B, "f18"),
    (0x4C, "f19"),
    (0x4D, "f20"),
    (0x50, "f22"),
    (0x53, "f25"),
    (0x54, "f27"),
    (0x55, "f29"),
    (0x58, "f32"),
];

const CANON_TV_TABLE: &[(u32, &str)] = &[
    (0x0C, "Bulb"),
    (0x10, "30\""),
    (0x13, "25\""),
    (0x15, "20\""),
    (0x18, "15\""),
    (0x1B, "13\""),
    (0x1D, "10\""),
    (0x20, "8\""),
    (0x23, "6\""),
    (0x25, "5\""),
    (0x28, "4\""),
    (0x2B, "3.2\""),
    (0x2D, "2.5\""),
    (0x30, "2\""),
    (0x33, "1.6\""),
    (0x35, "1.3\""),
    (0x38, "1\""),
    (0x3B, "0.8\""),
    (0x3D, "0.6\""),
    (0x40, "0.5\""),
    (0x43, "0.4\""),
    (0x45, "0.3\""),
    (0x48, "1/4"),
    (0x4B, "1/5"),
    (0x4D, "1/6"),
    (0x50, "1/8"),
    (0x53, "1/10"),
    (0x55, "1/13"),
    (0x58, "1/15"),
    (0x5B, "1/20"),
    (0x5D, "1/25"),
    (0x60, "1/30"),
    (0x63, "1/40"),
    (0x65, "1/50"),
    (0x68, "1/60"),
    (0x6B, "1/80"),
    (0x6D, "1/100"),
    (0x70, "1/125"),
    (0x73, "1/160"),
    (0x75, "1/200"),
    (0x78, "1/250"),
    (0x7B, "1/320"),
    (0x7D, "1/400"),
    (0x80, "1/500"),
    (0x83, "1/640"),
    (0x85, "1/800"),
    (0x88, "1/1000"),
    (0x8B, "1/1250"),
    (0x8D, "1/1600"),
    (0x90, "1/2000"),
    (0x93, "1/2500"),
    (0x95, "1/3200"),
    (0x98, "1/4000"),
    (0x9B, "1/5000"),
    (0x9D, "1/6400"),
    (0xA0, "1/8000"),
];

const CANON_ISO_TABLE: &[(u32, &str)] = &[
    (0x00, "auto"),
    (0x40, "50"),
    (0x48, "100"),
    (0x4B, "125"),
    (0x4D, "160"),
    (0x50, "200"),
    (0x53, "250"),
    (0x55, "320"),
    (0x58, "400"),
    (0x5B, "500"),
    (0x5D, "640"),
    (0x60, "800"),
    (0x63, "1000"),
    (0x65, "1250"),
    (0x68, "1600"),
    (0x6B, "2000"),
    (0x6D, "2500"),
    (0x70, "3200"),
    (0x73, "4000"),
    (0x75, "5000"),
    (0x78, "6400"),
    (0x7B, "8000"),
    (0x7D, "10000"),
    (0x80, "12800"),
    (0x83, "16000"),
    (0x85, "20000"),
    (0x88, "25600"),
    (0x8B, "32000"),
    (0x8D, "40000"),
    (0x90, "51200"),
    (0x98, "102400"),
];

const CANON_EV_TABLE: &[(u32, &str)] = &[
    (0xE8, "-3.0"),
    (0xEB, "-2.7"),
    (0xED, "-2.3"),
    (0xF0, "-2.0"),
    (0xF3, "-1.7"),
    (0xF5, "-1.3"),
    (0xF8, "-1.0"),
    (0xFB, "-0.7"),
    (0xFD, "-0.3"),
    (0x00, "0.0"),
    (0x03, "+0.3"),
    (0x05, "+0.7"),
    (0x08, "+1.0"),
    (0x0B, "+1.3"),
    (0x0D, "+1.7"),
    (0x10, "+2.0"),
    (0x13, "+2.3"),
    (0x15, "+2.7"),
    (0x18, "+3.0"),
];

const CANON_WB_TABLE: &[(u32, &str)] = &[
    (0, "auto"),
    (1, "daylight"),
    (2, "cloudy"),
    (3, "tungsten"),
    (4, "whitefluorescent"),
    (5, "flash"),
    (6, "custom"),
    (8, "shade"),
    (9, "colortemp"),
    (23, "awbwhite"),
];

const CANON_DRIVE_TABLE: &[(u32, &str)] = &[
    (0x00, "single"),
    (0x01, "highspeed"),
    (0x04, "lowspeed"),
    (0x05, "highspeed_plus"),
    (0x10, "self_10sec"),
    (0x11, "self_2sec"),
    (0x13, "silent_single"),
];

const CANON_SHOOTING_MODE_TABLE: &[(u32, &str)] = &[
    (0x00, "P"),
    (0x01, "Tv"),
    (0x02, "Av"),
    (0x03, "M"),
    (0x04, "Bulb"),
    (0x07, "C1"),
    (0x09, "A+"),
    (0x10, "C2"),
    (0x11, "C3"),
    (0x16, "A+"),
    (0x19, "C1"),
    (0x37, "Fv"),
];

const CANON_METERING_TABLE: &[(u32, &str)] = &[
    (1, "spot"),
    (3, "evaluative"),
    (4, "partial"),
    (5, "center_weighted"),
];

const CANON_PICTURE_STYLE_TABLE: &[(u32, &str)] = &[
    (0x87, "auto"),
    (0x81, "standard"),
    (0x82, "portrait"),
    (0x83, "landscape"),
    (0x88, "finedetail"),
    (0x84, "neutral"),
    (0x85, "faithful"),
    (0x86, "monochrome"),
    (0x21, "user1"),
    (0x22, "user2"),
    (0x23, "user3"),
];

fn decode_canon_code(table: &[(u32, &str)], code: u32) -> Option<String> {
    table
        .iter()
        .find(|(c, _)| *c == code)
        .map(|(_, label)| (*label).to_string())
}

fn encode_canon_code(table: &[(u32, &str)], label: &str) -> Option<u32> {
    table
        .iter()
        .find(|(_, l)| l.eq_ignore_ascii_case(label))
        .map(|(c, _)| *c)
}

fn decode_eos_prop(prop: u32, code: u32) -> Option<String> {
    match prop {
        EOS_DPC_SHOOTING_MODE | EOS_DPC_SHOOTING_MODE_DIAL => {
            decode_canon_code(CANON_SHOOTING_MODE_TABLE, code & 0xFF)
        }
        EOS_DPC_APERTURE => decode_canon_code(CANON_AV_TABLE, code & 0xFF),
        EOS_DPC_SHUTTER => decode_canon_code(CANON_TV_TABLE, code & 0xFF),
        EOS_DPC_ISO => decode_canon_code(CANON_ISO_TABLE, code & 0xFF),
        EOS_DPC_EXPOSURE_COMP => decode_canon_code(CANON_EV_TABLE, code & 0xFF),
        EOS_DPC_WHITE_BALANCE => decode_canon_code(CANON_WB_TABLE, code),
        EOS_DPC_COLOR_TEMP => {
            if (2000..=12000).contains(&code) {
                Some(format!("{}", code))
            } else {
                None
            }
        }
        EOS_DPC_DRIVE_MODE => decode_canon_code(CANON_DRIVE_TABLE, code & 0xFF),
        EOS_DPC_METERING_MODE => decode_canon_code(CANON_METERING_TABLE, code & 0xFF),
        EOS_DPC_PICTURE_STYLE => decode_canon_code(CANON_PICTURE_STYLE_TABLE, code & 0xFF),
        _ => None,
    }
}

fn encode_eos_prop(key: &str, value: &str, prefer_mode_dial: bool) -> Option<(u32, u32)> {
    match key {
        "shootingMode" => {
            let prop = if prefer_mode_dial {
                EOS_DPC_SHOOTING_MODE_DIAL
            } else {
                EOS_DPC_SHOOTING_MODE
            };
            encode_canon_code(CANON_SHOOTING_MODE_TABLE, value).map(|c| (prop, c))
        }
        "av" => encode_canon_code(CANON_AV_TABLE, value).map(|c| (EOS_DPC_APERTURE, c)),
        "tv" => encode_canon_code(CANON_TV_TABLE, value).map(|c| (EOS_DPC_SHUTTER, c)),
        "iso" => encode_canon_code(CANON_ISO_TABLE, value).map(|c| (EOS_DPC_ISO, c)),
        "exposure" => encode_canon_code(CANON_EV_TABLE, value).map(|c| (EOS_DPC_EXPOSURE_COMP, c)),
        "wb" => encode_canon_code(CANON_WB_TABLE, value).map(|c| (EOS_DPC_WHITE_BALANCE, c)),
        "colorTemp" => {
            let k = value
                .trim()
                .trim_end_matches(['K', 'k'])
                .parse::<u32>()
                .ok()?;
            let clamped = (k.clamp(2500, 10000) / 100) * 100;
            Some((EOS_DPC_COLOR_TEMP, clamped))
        }
        "drive" => encode_canon_code(CANON_DRIVE_TABLE, value).map(|c| (EOS_DPC_DRIVE_MODE, c)),
        "metering" => {
            encode_canon_code(CANON_METERING_TABLE, value).map(|c| (EOS_DPC_METERING_MODE, c))
        }
        "pictureStyle" => {
            encode_canon_code(CANON_PICTURE_STYLE_TABLE, value).map(|c| (EOS_DPC_PICTURE_STYLE, c))
        }
        _ => None,
    }
}

/// Parses Canon `0x9153` GetViewFinderData TLV chunks to extract the JPEG frame
/// and (when present) the camera's exact EVF sensor coordinate space dimensions.
fn parse_evf_payload(data: &[u8]) -> (Option<Vec<u8>>, Option<(u32, u32)>) {
    let mut off = 0usize;
    let mut jpeg: Option<Vec<u8>> = None;
    let mut dims: Option<(u32, u32)> = None;

    while off + 8 <= data.len() {
        let size =
            u32::from_le_bytes([data[off], data[off + 1], data[off + 2], data[off + 3]]) as usize;
        let block_type =
            u32::from_le_bytes([data[off + 4], data[off + 5], data[off + 6], data[off + 7]]);
        if size < 8 || off + size > data.len() {
            break;
        }
        let body = &data[off + 8..off + size];
        match block_type {
            1 => {
                if let Some(j) = extract_jpeg_slice(body) {
                    jpeg = Some(j.to_vec());
                }
            }
            // Visible / sensor EVF coordinate bounds (e.g. 6720x4480 on EOS R)
            0x06 | 0x0E if body.len() >= 8 => {
                let w = u32::from_le_bytes([body[0], body[1], body[2], body[3]]);
                let h = u32::from_le_bytes([body[4], body[5], body[6], body[7]]);
                if (640..=16384).contains(&w) && (400..=16384).contains(&h) {
                    dims = Some((w, h));
                }
            }
            _ => {}
        }
        off += size;
    }

    if jpeg.is_none() {
        jpeg = extract_jpeg_slice(data).map(|s| s.to_vec());
    }
    (jpeg, dims)
}

fn extension_for_ptp_format(format: u16) -> &'static str {
    match format {
        0xB108 => "CR3",
        0xB103 => "CR2",
        0xB101 => "CRW",
        0xB10B => "HIF",
        0x3801 => "JPG",
        0x3800 => "RAW",
        _ => "CR3",
    }
}

fn extract_jpeg_slice(data: &[u8]) -> Option<&[u8]> {
    let start = data.windows(2).position(|w| w == [0xFF, 0xD8])?;
    let tail = &data[start..];
    if let Some(end_rel) = tail.windows(2).rposition(|w| w == [0xFF, 0xD9]) {
        Some(&tail[..end_rel + 2])
    } else {
        Some(tail)
    }
}

// =========================================================================
// Dedicated MTA Worker Thread per Connected WPD USB Camera
// =========================================================================

#[derive(Clone, Debug)]
struct PendingTransfer {
    handle: u32,
    format: u16,
    filename: Option<String>,
    needs_transfer_complete: bool,
}

enum WorkerCmd {
    GetState(Sender<Result<TetherCameraState, String>>),
    SetSetting {
        key: String,
        value: String,
        reply: Sender<Result<TetherCameraState, String>>,
    },
    TriggerAf(Sender<Result<(), String>>),
    FocusAt {
        nx: f32,
        ny: f32,
        reply: Sender<Result<(), String>>,
    },
    SetLiveViewZoom {
        zoom: u8,
        nx: Option<f32>,
        ny: Option<f32>,
        reply: Sender<Result<u8, String>>,
    },
    ToggleLiveView {
        enabled: bool,
        reply: Sender<Result<bool, String>>,
    },
    LiveViewFrame(Sender<Result<Vec<u8>, String>>),
    Capture {
        download_dir: Option<String>,
        auto_af: bool,
        reply: Sender<Result<TetherCaptureResult, String>>,
    },
    PollNewShots {
        download_dir: String,
        reply: Sender<Result<Vec<TetherSavedFile>, String>>,
    },
    Shutdown(Sender<()>),
}

struct PriorityGuard {
    flag: Arc<AtomicBool>,
}

impl PriorityGuard {
    fn acquire(flag: &Arc<AtomicBool>) -> Self {
        flag.store(true, Ordering::Release);
        Self {
            flag: Arc::clone(flag),
        }
    }
}

impl Drop for PriorityGuard {
    fn drop(&mut self) {
        self.flag.store(false, Ordering::Release);
    }
}

pub struct WpdCameraHandle {
    tx: Sender<WorkerCmd>,
    priority_busy: Arc<AtomicBool>,
}

impl WpdCameraHandle {
    pub fn connect(device_id: String) -> Result<(Self, TetherCameraState), String> {
        let (tx, rx) = mpsc::channel::<WorkerCmd>();
        let (init_tx, init_rx) = mpsc::channel::<Result<TetherCameraState, String>>();
        let priority_busy = Arc::new(AtomicBool::new(false));
        let worker_busy = Arc::clone(&priority_busy);

        thread::Builder::new()
            .name("imagelab-wpd-tether".to_string())
            .spawn(move || {
                run_wpd_worker(device_id, rx, init_tx, worker_busy);
            })
            .map_err(|e| format!("Failed to spawn WPD tether thread: {}", e))?;

        let initial_state = init_rx
            .recv_timeout(Duration::from_secs(12))
            .map_err(|_| "Timed out connecting to USB camera".to_string())??;

        Ok((Self { tx, priority_busy }, initial_state))
    }

    pub fn get_state(&self) -> Result<TetherCameraState, String> {
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::GetState(reply))
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Timed out reading USB camera state".to_string())?
    }

    pub fn set_setting(&self, key: String, value: String) -> Result<TetherCameraState, String> {
        let _guard = PriorityGuard::acquire(&self.priority_busy);
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::SetSetting { key, value, reply })
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Timed out updating USB camera setting".to_string())?
    }

    pub fn trigger_af(&self) -> Result<(), String> {
        let _guard = PriorityGuard::acquire(&self.priority_busy);
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::TriggerAf(reply))
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Timed out triggering USB camera AF".to_string())?
    }

    pub fn focus_at(&self, nx: f32, ny: f32) -> Result<(), String> {
        let _guard = PriorityGuard::acquire(&self.priority_busy);
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::FocusAt { nx, ny, reply })
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Timed out setting USB camera focus point".to_string())?
    }

    pub fn set_liveview_zoom(&self, zoom: u8, nx: Option<f32>, ny: Option<f32>) -> Result<u8, String> {
        let _guard = PriorityGuard::acquire(&self.priority_busy);
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::SetLiveViewZoom {
                zoom,
                nx,
                ny,
                reply,
            })
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Timed out setting Live View zoom".to_string())?
    }

    pub fn toggle_liveview(&self, enabled: bool) -> Result<bool, String> {
        let _guard = PriorityGuard::acquire(&self.priority_busy);
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::ToggleLiveView { enabled, reply })
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Timed out toggling Live View".to_string())?
    }

    pub fn liveview_frame(&self) -> Result<Vec<u8>, String> {
        // Yield immediately if Capture, Touch-AF, or a dial change is in progress
        if self.priority_busy.load(Ordering::Acquire) {
            return Ok(Vec::new());
        }
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::LiveViewFrame(reply))
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(6))
            .map_err(|_| "Timed out reading Live View frame".to_string())?
    }

    pub fn capture(
        &self,
        download_dir: Option<String>,
        auto_af: bool,
    ) -> Result<TetherCaptureResult, String> {
        let _guard = PriorityGuard::acquire(&self.priority_busy);
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::Capture {
                download_dir,
                auto_af,
                reply,
            })
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(25))
            .map_err(|_| "Timed out waiting for USB shutter capture".to_string())?
    }

    pub fn poll_new_shots(&self, download_dir: String) -> Result<Vec<TetherSavedFile>, String> {
        if self.priority_busy.load(Ordering::Acquire) {
            return Ok(Vec::new());
        }
        let (reply, rx) = mpsc::channel();
        self.tx
            .send(WorkerCmd::PollNewShots {
                download_dir,
                reply,
            })
            .map_err(|_| "USB camera worker stopped".to_string())?;
        rx.recv_timeout(Duration::from_secs(15))
            .map_err(|_| "Timed out polling USB camera shots".to_string())?
    }

    pub fn shutdown(&self) {
        let (reply, rx) = mpsc::channel();
        if self.tx.send(WorkerCmd::Shutdown(reply)).is_ok() {
            let _ = rx.recv_timeout(Duration::from_secs(3));
        }
    }
}

struct WpdSessionState {
    device: IPortableDevice,
    device_meta: TetherCameraDevice,
    firmware: Option<String>,
    is_canon_eos: bool,
    ops: HashSet<u16>,
    live_view_active: bool,
    live_view_zoom: u8,
    evf_coord_w: u32,
    evf_coord_h: u32,
    props: HashMap<u32, u32>,
    avail: HashMap<u32, Vec<u32>>,
    battery_level: Option<String>,
    shots_remaining: Option<u64>,
    pending_transfers: Vec<PendingTransfer>,
    downloaded_handles: HashSet<u32>,
    shot_seq: u32,
}

impl WpdSessionState {
    fn eos_set_prop(&self, prop_code: u32, value: u32) -> Result<u32, String> {
        let mut payload = [0u8; 12];
        payload[0..4].copy_from_slice(&12u32.to_le_bytes());
        payload[4..8].copy_from_slice(&prop_code.to_le_bytes());
        payload[8..12].copy_from_slice(&value.to_le_bytes());
        wpd_send_write_data(&self.device, EOS_OC_SET_DEVICE_PROP_VALUE_EX, &[], &payload)
    }

    fn drain_eos_events(&mut self, passes: usize) {
        if !self.is_canon_eos {
            return;
        }
        for _ in 0..passes {
            let Ok((rc, data)) = wpd_send_read_data(&self.device, EOS_OC_GET_EVENT, &[]) else {
                break;
            };
            if rc != PTP_RC_OK || data.len() < 8 {
                break;
            }
            let parsed_any = self.parse_eos_event_stream(&data);
            if !parsed_any {
                break;
            }
        }
    }

    fn parse_eos_event_stream(&mut self, data: &[u8]) -> bool {
        let mut off = 0usize;
        let mut any = false;
        while off + 8 <= data.len() {
            let size = u32::from_le_bytes([data[off], data[off + 1], data[off + 2], data[off + 3]])
                as usize;
            let code =
                u32::from_le_bytes([data[off + 4], data[off + 5], data[off + 6], data[off + 7]]);
            if size < 8 || code == 0 || off + size > data.len() {
                break;
            }
            any = true;
            let block = &data[off..off + size];
            match code {
                EOS_EC_PROP_VALUE_CHANGED if block.len() >= 16 => {
                    let prop = u32::from_le_bytes([block[8], block[9], block[10], block[11]]);
                    let val = u32::from_le_bytes([block[12], block[13], block[14], block[15]]);
                    self.props.insert(prop, val);
                    if prop == EOS_DPC_BATTERY_LEVEL {
                        let pct = match val {
                            0 => "Low".to_string(),
                            1 => "25%".to_string(),
                            2 => "50%".to_string(),
                            3 => "75%".to_string(),
                            4 => "100%".to_string(),
                            5 => "AC".to_string(),
                            6..=100 => format!("{}%", val),
                            _ => format!("{}", val),
                        };
                        self.battery_level = Some(pct);
                    } else if prop == EOS_DPC_AVAILABLE_SHOTS && val > 0 {
                        self.shots_remaining = Some(val as u64);
                    }
                }
                EOS_EC_AVAIL_LIST_CHANGED if block.len() >= 20 => {
                    let prop = u32::from_le_bytes([block[8], block[9], block[10], block[11]]);
                    let count =
                        u32::from_le_bytes([block[16], block[17], block[18], block[19]]) as usize;
                    let max_items = ((block.len() - 20) / 4).min(count).min(256);
                    let mut list = Vec::with_capacity(max_items);
                    for i in 0..max_items {
                        let p = 20 + i * 4;
                        list.push(u32::from_le_bytes([
                            block[p],
                            block[p + 1],
                            block[p + 2],
                            block[p + 3],
                        ]));
                    }
                    // Always record even empty AVAIL lists so mode changes lock/unlock dials accurately
                    self.avail.insert(prop, list);
                }
                EOS_EC_REQUEST_OBJECT_TRANSFER if block.len() >= 16 => {
                    let handle = u32::from_le_bytes([block[8], block[9], block[10], block[11]]);
                    let fmt = u16::from_le_bytes([block[12], block[13]]);
                    if !self.downloaded_handles.contains(&handle) {
                        self.pending_transfers.push(PendingTransfer {
                            handle,
                            format: fmt,
                            filename: None,
                            needs_transfer_complete: true,
                        });
                    }
                }
                EOS_EC_OBJECT_ADDED_EX if block.len() >= 36 => {
                    let handle = u32::from_le_bytes([block[8], block[9], block[10], block[11]]);
                    let fmt = u16::from_le_bytes([block[16], block[17]]);
                    let name = read_cstr_ascii(&block[36..]);
                    if !self.downloaded_handles.contains(&handle) {
                        self.pending_transfers.push(PendingTransfer {
                            handle,
                            format: fmt,
                            filename: name,
                            needs_transfer_complete: false,
                        });
                    }
                }
                EOS_EC_OBJECT_ADDED_EX64 if block.len() >= 40 => {
                    let handle = u32::from_le_bytes([block[8], block[9], block[10], block[11]]);
                    let fmt = u16::from_le_bytes([block[16], block[17]]);
                    let name = read_cstr_ascii(&block[40..]);
                    if !self.downloaded_handles.contains(&handle) {
                        self.pending_transfers.push(PendingTransfer {
                            handle,
                            format: fmt,
                            filename: name,
                            needs_transfer_complete: false,
                        });
                    }
                }
                _ => {}
            }
            off += size;
        }
        any
    }

    fn build_control(&self, prop: u32) -> Option<TetherSettingControl> {
        let cur_code = *self.props.get(&prop)?;
        let value = decode_eos_prop(prop, cur_code)?;
        let mut ability = Vec::new();
        if let Some(raw_list) = self.avail.get(&prop) {
            for &c in raw_list {
                if let Some(lbl) = decode_eos_prop(prop, c) {
                    if !ability.contains(&lbl) {
                        ability.push(lbl);
                    }
                }
            }
        }
        let writable = ability.len() > 1;
        if !ability.contains(&value) {
            ability.insert(0, value.clone());
        }
        Some(TetherSettingControl {
            value,
            ability,
            writable,
        })
    }

    fn build_shooting_mode_control(&self) -> Option<TetherSettingControl> {
        // EOS R/R5/R6 expose writable electronic mode dial via 0xD138; mechanical DSLRs expose 0xD105
        if let Some(dial) = self.build_control(EOS_DPC_SHOOTING_MODE_DIAL) {
            if dial.writable || self.props.get(&EOS_DPC_SHOOTING_MODE).is_none() {
                return Some(dial);
            }
        }
        self.build_control(EOS_DPC_SHOOTING_MODE)
    }

    fn snapshot_state(&self) -> TetherCameraState {
        TetherCameraState {
            connected: true,
            device: Some(self.device_meta.clone()),
            firmware: self.firmware.clone(),
            lens: None,
            battery_level: self.battery_level.clone(),
            battery_quality: None,
            shots_remaining: self.shots_remaining,
            live_view_active: self.live_view_active,
            live_view_zoom: self.live_view_zoom,
            settings: TetherCameraSettings {
                shooting_mode: self.build_shooting_mode_control(),
                av: self.build_control(EOS_DPC_APERTURE),
                tv: self.build_control(EOS_DPC_SHUTTER),
                iso: self.build_control(EOS_DPC_ISO),
                exposure: self.build_control(EOS_DPC_EXPOSURE_COMP),
                wb: self.build_control(EOS_DPC_WHITE_BALANCE),
                color_temp: self.build_control(EOS_DPC_COLOR_TEMP),
                drive: self.build_control(EOS_DPC_DRIVE_MODE),
                metering: self.build_control(EOS_DPC_METERING_MODE),
                picture_style: self.build_control(EOS_DPC_PICTURE_STYLE),
                quality: None,
            },
        }
    }

    fn download_pending(&mut self, download_dir: &str) -> Result<Vec<TetherSavedFile>, String> {
        let pending = std::mem::take(&mut self.pending_transfers);
        let mut saved = Vec::new();

        for item in pending {
            if self.downloaded_handles.contains(&item.handle) {
                continue;
            }
            let mut filename = item.filename.clone();
            let mut format = item.format;
            if filename.is_none() {
                if let Ok((PTP_RC_OK, info_bytes)) =
                    wpd_send_read_data(&self.device, PTP_OC_GET_OBJECT_INFO, &[item.handle])
                {
                    if let Some((n, fmt, _sz)) = parse_ptp_object_info_filename(&info_bytes) {
                        if !n.is_empty() {
                            filename = Some(n);
                        }
                        if fmt != 0 {
                            format = fmt;
                        }
                    }
                }
            }

            let raw_name = filename.unwrap_or_else(|| {
                self.shot_seq += 1;
                format!(
                    "IMG_USB_{:04}.{}",
                    self.shot_seq,
                    extension_for_ptp_format(format)
                )
            });

            let bytes = match wpd_send_read_data(&self.device, PTP_OC_GET_OBJECT, &[item.handle]) {
                Ok((PTP_RC_OK, b)) if !b.is_empty() => b,
                _ => self.download_via_eos_partial(item.handle)?,
            };

            if item.needs_transfer_complete && self.ops.contains(&(EOS_OC_TRANSFER_COMPLETE as u16)) {
                let _ = wpd_send_no_data(&self.device, EOS_OC_TRANSFER_COMPLETE, &[item.handle]);
            }
            self.downloaded_handles.insert(item.handle);

            if !bytes.is_empty() {
                let sf = write_tether_file(download_dir, &raw_name, &bytes)?;
                saved.push(sf);
            }
        }
        Ok(saved)
    }

    fn download_via_eos_partial(&self, handle: u32) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        let mut offset: u32 = 0;
        let chunk_size: u32 = 512 * 1024;
        loop {
            let (rc, chunk) = wpd_send_read_data(
                &self.device,
                EOS_OC_GET_PARTIAL_OBJECT,
                &[handle, offset, chunk_size],
            )?;
            if rc != PTP_RC_OK || chunk.is_empty() {
                break;
            }
            let n = chunk.len() as u32;
            out.extend_from_slice(&chunk);
            offset = offset.saturating_add(n);
            if n < chunk_size || out.len() > 150 * 1024 * 1024 {
                break;
            }
        }
        Ok(out)
    }

    fn cleanup(&mut self) {
        if self.is_canon_eos {
            if self.live_view_active {
                let _ = self.eos_set_prop(EOS_DPC_EVF_OUTPUT_DEVICE, 1);
            }
            let _ = wpd_send_no_data(&self.device, EOS_OC_SET_EVENT_MODE, &[0]);
            let _ = wpd_send_no_data(&self.device, EOS_OC_SET_REMOTE_MODE, &[0]);
        }
        unsafe {
            let _ = self.device.Close();
        }
    }
}

fn read_cstr_ascii(slice: &[u8]) -> Option<String> {
    let end = slice.iter().position(|&b| b == 0).unwrap_or(slice.len());
    if end == 0 {
        return None;
    }
    let s = String::from_utf8_lossy(&slice[..end]).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn sanitize_name(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("IMG_USB.CR3");
    let cleaned: String = base
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();
    if cleaned.is_empty() || cleaned.starts_with('.') {
        "IMG_USB.CR3".to_string()
    } else {
        cleaned
    }
}

fn write_tether_file(dir: &str, raw_name: &str, bytes: &[u8]) -> Result<TetherSavedFile, String> {
    let safe_name = sanitize_name(raw_name);
    let mut target = Path::new(dir).join(&safe_name);
    if target.exists() {
        let stem = target
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("IMG_USB");
        let ext = target.extension().and_then(|s| s.to_str()).unwrap_or("CR3");
        for i in 1..1000u32 {
            let cand = Path::new(dir).join(format!("{}_{:03}.{}", stem, i, ext));
            if !cand.exists() {
                target = cand;
                break;
            }
        }
    }
    fs::write(&target, bytes).map_err(|e| format!("Failed to save {}: {}", safe_name, e))?;
    let final_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&safe_name)
        .to_string();
    let meta = fs::metadata(&target).map_err(|e| e.to_string())?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let mime = match final_name.rsplit('.').next().map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("cr3") => "image/x-canon-cr3",
        Some("cr2") => "image/x-canon-cr2",
        Some("hif") | Some("heif") => "image/heif",
        _ => "application/octet-stream",
    }
    .to_string();
    Ok(TetherSavedFile {
        path: target.to_string_lossy().to_string(),
        name: final_name,
        mime,
        size: bytes.len() as u64,
        last_modified_ms: mtime,
    })
}

fn run_wpd_worker(
    device_id: String,
    rx: Receiver<WorkerCmd>,
    init_tx: Sender<Result<TetherCameraState, String>>,
    priority_busy: Arc<AtomicBool>,
) {
    let _com = ComGuard::new();

    let open_res: Result<WpdSessionState, String> = (|| {
        let device: IPortableDevice = unsafe {
            CoCreateInstance(&PortableDeviceFTM, None, CLSCTX_INPROC_SERVER)
                .map_err(|e| format!("Failed to create WPD device instance: {}", e))?
        };
        let client_info = create_client_info()?;
        let wide_id = to_wide_null(&device_id);
        unsafe {
            device
                .Open(PCWSTR(wide_id.as_ptr()), &client_info)
                .map_err(|e| {
                    format!(
                        "Could not open USB camera via WPD ({}). Close Canon EOS Utility or other camera apps if running.",
                        e
                    )
                })?;
        }

        let mut model = "USB Camera".to_string();
        let mut manufacturer = "Camera".to_string();
        let mut firmware = None;
        let mut ops = HashSet::new();

        if let Ok((PTP_RC_OK, info_bytes)) =
            wpd_send_read_data(&device, PTP_OC_GET_DEVICE_INFO, &[])
        {
            if let Some(info) = parse_ptp_device_info(&info_bytes) {
                if !info.model.is_empty() {
                    model = info.model;
                }
                if !info.manufacturer.is_empty() {
                    manufacturer = info.manufacturer;
                }
                if !info.firmware.is_empty() {
                    firmware = Some(info.firmware);
                }
                ops = info.ops;
            }
        }

        let is_canon_eos = ops.contains(&(EOS_OC_SET_REMOTE_MODE as u16))
            || ops.contains(&(EOS_OC_GET_EVENT as u16))
            || manufacturer.to_lowercase().contains("canon");

        let device_meta = TetherCameraDevice {
            id: format!("wpd:{}", device_id),
            name: model,
            manufacturer,
            transport: TetherTransport::WpdUsb,
            endpoint: device_id,
            controllable: true,
            hint: Some(if is_canon_eos {
                "Canon EOS USB-PTP (Native Windows WPD)".to_string()
            } else {
                "Standard USB-PTP (Native Windows WPD)".to_string()
            }),
        };

        let mut session = WpdSessionState {
            device,
            device_meta,
            firmware,
            is_canon_eos,
            ops,
            live_view_active: false,
            live_view_zoom: 1,
            evf_coord_w: 6720,
            evf_coord_h: 4480,
            props: HashMap::new(),
            avail: HashMap::new(),
            battery_level: None,
            shots_remaining: None,
            pending_transfers: Vec::new(),
            downloaded_handles: HashSet::new(),
            shot_seq: 0,
        };

        if session.is_canon_eos {
            let _ = wpd_send_no_data(&session.device, EOS_OC_SET_REMOTE_MODE, &[1]);
            let _ = wpd_send_no_data(&session.device, EOS_OC_SET_EVENT_MODE, &[1]);
            // Set CaptureDestination first (0x06 = Card + PC, fallback 0x02 = Host PC),
            // then report PC HDD capacity so the EOS R enables Host-PC shot transfers.
            let rc_dest = session.eos_set_prop(EOS_DPC_CAPTURE_DEST, 0x06);
            if !matches!(rc_dest, Ok(PTP_RC_OK)) {
                let _ = session.eos_set_prop(EOS_DPC_CAPTURE_DEST, 0x02);
            }
            let _ = wpd_send_no_data(
                &session.device,
                EOS_OC_PC_HDD_CAPACITY,
                &[0x0010_0000, 0x1000, 1],
            );
            thread::sleep(Duration::from_millis(120));
            session.drain_eos_events(4);
        }

        Ok(session)
    })();

    let mut session = match open_res {
        Ok(s) => {
            let _ = init_tx.send(Ok(s.snapshot_state()));
            s
        }
        Err(err) => {
            let _ = init_tx.send(Err(err));
            return;
        }
    };

    while let Ok(cmd) = rx.recv() {
        match cmd {
            WorkerCmd::GetState(reply) => {
                session.drain_eos_events(2);
                let _ = reply.send(Ok(session.snapshot_state()));
            }
            WorkerCmd::SetSetting { key, value, reply } => {
                let prefer_mode_dial = session
                    .avail
                    .get(&EOS_DPC_SHOOTING_MODE_DIAL)
                    .map(|l| l.len() > 1)
                    .unwrap_or(false);
                let res = if !session.is_canon_eos {
                    Err("Exposure dial control over WPD USB-PTP currently supports Canon EOS bodies.".to_string())
                } else if let Some((prop, code)) = encode_eos_prop(&key, &value, prefer_mode_dial) {
                    // When adjusting Kelvin temperature, automatically switch WB to Color Temp (9) first
                    if prop == EOS_DPC_COLOR_TEMP
                        && session.props.get(&EOS_DPC_WHITE_BALANCE).copied() != Some(9)
                    {
                        let _ = session.eos_set_prop(EOS_DPC_WHITE_BALANCE, 9);
                        thread::sleep(Duration::from_millis(60));
                    }
                    match session.eos_set_prop(prop, code) {
                        Ok(PTP_RC_OK) | Ok(PTP_RC_DEVICE_BUSY) => {
                            let settle_ms = if key == "shootingMode" { 180 } else { 85 };
                            thread::sleep(Duration::from_millis(settle_ms));
                            session.drain_eos_events(4);
                            Ok(session.snapshot_state())
                        }
                        Ok(rc) => Err(format!(
                            "Camera rejected {} = {} (PTP 0x{:04X}; locked in current mode)",
                            key, value, rc
                        )),
                        Err(e) => Err(e),
                    }
                } else {
                    Err(format!("Unsupported setting value: {} = {}", key, value))
                };
                let _ = reply.send(res);
            }
            WorkerCmd::TriggerAf(reply) => {
                let res = if session.is_canon_eos {
                    let _ = wpd_send_no_data_retry(&session.device, EOS_OC_REMOTE_RELEASE_ON, &[1, 0], 4);
                    thread::sleep(Duration::from_millis(600));
                    let _ = wpd_send_no_data_retry(&session.device, EOS_OC_REMOTE_RELEASE_OFF, &[1], 4);
                    session.drain_eos_events(2);
                    Ok(())
                } else {
                    Ok(())
                };
                let _ = reply.send(res);
            }
            WorkerCmd::FocusAt { nx, ny, reply } => {
                let res = if !session.is_canon_eos {
                    Err("Touch AF over WPD USB-PTP currently supports Canon EOS bodies.".to_string())
                } else {
                    // Drain any queued camera events before repositioning AF
                    session.drain_eos_events(2);
                    let x = ((nx.clamp(0.03, 0.97)) * session.evf_coord_w as f32).round() as u32;
                    let y = ((ny.clamp(0.03, 0.97)) * session.evf_coord_h as f32).round() as u32;
                    if session.ops.contains(&(EOS_OC_TOUCH_AF_POSITION as u16)) {
                        let _ = wpd_send_no_data_retry(
                            &session.device,
                            EOS_OC_TOUCH_AF_POSITION,
                            &[3, x, y],
                            4,
                        );
                    }
                    // If currently zoomed in (5x/10x), also pan zoom window to clicked spot
                    if session.live_view_zoom > 1 && session.ops.contains(&(EOS_OC_ZOOM_POSITION as u16))
                    {
                        let _ = wpd_send_no_data_retry(
                            &session.device,
                            EOS_OC_ZOOM_POSITION,
                            &[x, y],
                            3,
                        );
                    }
                    thread::sleep(Duration::from_millis(70));
                    // Drive Dual Pixel CMOS AF cleanly with Half-Press (0x9128 [1,0]) instead of
                    // aborting early with DoAf(0), giving the RF/EF lens time to acquire focus lock.
                    let _ = wpd_send_no_data_retry(
                        &session.device,
                        EOS_OC_REMOTE_RELEASE_ON,
                        &[1, 0],
                        5,
                    );
                    thread::sleep(Duration::from_millis(620));
                    let _ = wpd_send_no_data_retry(
                        &session.device,
                        EOS_OC_REMOTE_RELEASE_OFF,
                        &[1],
                        4,
                    );
                    session.drain_eos_events(2);
                    Ok(())
                };
                let _ = reply.send(res);
            }
            WorkerCmd::SetLiveViewZoom {
                zoom,
                nx,
                ny,
                reply,
            } => {
                let res = if !session.is_canon_eos {
                    Ok(1)
                } else {
                    if session.ops.contains(&(EOS_OC_ZOOM as u16)) {
                        let _ = wpd_send_no_data(&session.device, EOS_OC_ZOOM, &[zoom as u32]);
                    }
                    if zoom > 1 && session.ops.contains(&(EOS_OC_ZOOM_POSITION as u16)) {
                        let x = ((nx.unwrap_or(0.5).clamp(0.05, 0.95))
                            * session.evf_coord_w as f32)
                            .round() as u32;
                        let y = ((ny.unwrap_or(0.5).clamp(0.05, 0.95))
                            * session.evf_coord_h as f32)
                            .round() as u32;
                        let _ = wpd_send_no_data(&session.device, EOS_OC_ZOOM_POSITION, &[x, y]);
                    }
                    session.live_view_zoom = zoom;
                    session.drain_eos_events(2);
                    Ok(zoom)
                };
                let _ = reply.send(res);
            }
            WorkerCmd::ToggleLiveView { enabled, reply } => {
                let res = if !session.is_canon_eos {
                    Err("USB Live View over WPD currently supports Canon EOS bodies.".to_string())
                } else {
                    session.drain_eos_events(2);
                    // On Canon EOS R, 0xD1B0=3 (TFT+PC) often returns 0x2019 (BUSY) while
                    // transitioning — retry on BUSY instead of immediately overriding with 2.
                    let target = if enabled { 3 } else { 1 };
                    let mut rc = session.eos_set_prop(EOS_DPC_EVF_OUTPUT_DEVICE, target);
                    if matches!(rc, Ok(PTP_RC_DEVICE_BUSY)) {
                        for _ in 0..4 {
                            thread::sleep(Duration::from_millis(90));
                            session.drain_eos_events(2);
                            rc = session.eos_set_prop(EOS_DPC_EVF_OUTPUT_DEVICE, target);
                            if !matches!(rc, Ok(PTP_RC_DEVICE_BUSY)) {
                                break;
                            }
                        }
                    }
                    if enabled && !matches!(rc, Ok(PTP_RC_OK) | Ok(PTP_RC_DEVICE_BUSY)) {
                        let _ = session.eos_set_prop(EOS_DPC_EVF_OUTPUT_DEVICE, 2);
                    }
                    session.live_view_active = enabled;
                    if !enabled {
                        session.live_view_zoom = 1;
                    }
                    thread::sleep(Duration::from_millis(if enabled { 320 } else { 120 }));
                    session.drain_eos_events(2);
                    Ok(enabled)
                };
                let _ = reply.send(res);
            }
            WorkerCmd::LiveViewFrame(reply) => {
                if !session.live_view_active
                    || !session.is_canon_eos
                    || priority_busy.load(Ordering::Acquire)
                {
                    let _ = reply.send(Ok(Vec::new()));
                    continue;
                }
                let res = match wpd_send_read_data(
                    &session.device,
                    EOS_OC_GET_VIEWFINDER_DATA,
                    &[0x0010_0000],
                ) {
                    Ok((PTP_RC_OK, bytes)) => {
                        let (jpg, dims) = parse_evf_payload(&bytes);
                        if let Some((w, h)) = dims {
                            session.evf_coord_w = w;
                            session.evf_coord_h = h;
                        }
                        Ok(jpg.unwrap_or_default())
                    }
                    Ok((PTP_RC_DEVICE_BUSY, _)) => Ok(Vec::new()),
                    Ok(_) => Ok(Vec::new()),
                    Err(e) => Err(e),
                };
                let _ = reply.send(res);
            }
            WorkerCmd::Capture {
                download_dir,
                auto_af,
                reply,
            } => {
                let res = (|| {
                    if session.is_canon_eos {
                        // Drain pending camera events first so Live View / AF state doesn't stall shutter
                        session.drain_eos_events(2);

                        if session.ops.contains(&(EOS_OC_REMOTE_RELEASE_ON as u16))
                            || session.ops.is_empty()
                        {
                            if auto_af {
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_ON,
                                    &[1, 0],
                                    5,
                                );
                                thread::sleep(Duration::from_millis(340));
                                let rc = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_ON,
                                    &[2, 0],
                                    5,
                                )?;
                                thread::sleep(Duration::from_millis(100));
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_OFF,
                                    &[2],
                                    4,
                                );
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_OFF,
                                    &[1],
                                    4,
                                );
                                if rc != PTP_RC_OK {
                                    // Fallback to immediate full press (3 = without AF-lock gate)
                                    let _ = wpd_send_no_data_retry(
                                        &session.device,
                                        EOS_OC_REMOTE_RELEASE_ON,
                                        &[3, 0],
                                        4,
                                    );
                                    thread::sleep(Duration::from_millis(90));
                                    let _ = wpd_send_no_data_retry(
                                        &session.device,
                                        EOS_OC_REMOTE_RELEASE_OFF,
                                        &[3],
                                        4,
                                    );
                                }
                            } else {
                                // Instant shutter release without AF-lock blocking (ideal right after Touch-AF)
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_ON,
                                    &[3, 0],
                                    5,
                                )?;
                                thread::sleep(Duration::from_millis(90));
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_OFF,
                                    &[3],
                                    4,
                                );
                            }
                        } else {
                            let _ = wpd_send_no_data_retry(
                                &session.device,
                                EOS_OC_REMOTE_RELEASE,
                                &[],
                                4,
                            );
                        }

                        // Fast event polling (60ms steps); if One-Shot AF blocked shutter after 1.1s,
                        // retry once with immediate full press (param 3) so capture never silently drops.
                        let start = Instant::now();
                        let deadline = start + Duration::from_secs(6);
                        let mut fallback_fired = !auto_af;
                        while Instant::now() < deadline {
                            thread::sleep(Duration::from_millis(60));
                            session.drain_eos_events(3);
                            if !session.pending_transfers.is_empty() {
                                // Brief window for RAW+JPG sibling handle to queue
                                thread::sleep(Duration::from_millis(120));
                                session.drain_eos_events(3);
                                break;
                            }
                            if !fallback_fired && start.elapsed() > Duration::from_millis(1100) {
                                fallback_fired = true;
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_ON,
                                    &[3, 0],
                                    3,
                                );
                                thread::sleep(Duration::from_millis(90));
                                let _ = wpd_send_no_data_retry(
                                    &session.device,
                                    EOS_OC_REMOTE_RELEASE_OFF,
                                    &[3],
                                    3,
                                );
                            }
                        }

                        let out = if let Some(dir) = download_dir.as_deref() {
                            let saved = session.download_pending(dir)?;
                            let msg = if saved.is_empty() {
                                "Shutter fired over USB (no file event returned — check SD card / mode)"
                                    .to_string()
                            } else {
                                format!(
                                    "Captured {}",
                                    saved
                                        .iter()
                                        .map(|f| f.name.as_str())
                                        .collect::<Vec<_>>()
                                        .join(" + ")
                                )
                            };
                            Ok(TetherCaptureResult {
                                saved_files: saved,
                                message: msg,
                            })
                        } else {
                            let pending = std::mem::take(&mut session.pending_transfers);
                            for item in pending {
                                if item.needs_transfer_complete {
                                    let _ = wpd_send_no_data(
                                        &session.device,
                                        EOS_OC_TRANSFER_COMPLETE,
                                        &[item.handle],
                                    );
                                }
                            }
                            Ok(TetherCaptureResult {
                                saved_files: Vec::new(),
                                message: "Shutter fired over USB (pick a Shoot Folder to download RAW/JPG)"
                                    .to_string(),
                            })
                        };

                        // If Live View was active, let the camera settle briefly so EVF stream resumes cleanly
                        if session.live_view_active {
                            thread::sleep(Duration::from_millis(120));
                            session.drain_eos_events(2);
                        }
                        out
                    } else {
                        let rc = wpd_send_no_data(&session.device, PTP_OC_INITIATE_CAPTURE, &[0, 0])?;
                        if rc != PTP_RC_OK {
                            return Err(format!("USB-PTP capture returned 0x{:04X}", rc));
                        }
                        Ok(TetherCaptureResult {
                            saved_files: Vec::new(),
                            message: "Shutter fired via USB-PTP".to_string(),
                        })
                    }
                })();
                let _ = reply.send(res);
            }
            WorkerCmd::PollNewShots {
                download_dir,
                reply,
            } => {
                session.drain_eos_events(3);
                let res = if !session.pending_transfers.is_empty() {
                    session.download_pending(&download_dir)
                } else {
                    Ok(Vec::new())
                };
                let _ = reply.send(res);
            }
            WorkerCmd::Shutdown(reply) => {
                session.cleanup();
                let _ = reply.send(());
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_and_encodes_canon_apex_tables() {
        assert_eq!(decode_eos_prop(EOS_DPC_APERTURE, 0x20).as_deref(), Some("f2.8"));
        assert_eq!(decode_eos_prop(EOS_DPC_SHUTTER, 0x78).as_deref(), Some("1/250"));
        assert_eq!(decode_eos_prop(EOS_DPC_ISO, 0x60).as_deref(), Some("800"));
        assert_eq!(decode_eos_prop(EOS_DPC_SHOOTING_MODE_DIAL, 0x37).as_deref(), Some("Fv"));
        assert_eq!(decode_eos_prop(EOS_DPC_COLOR_TEMP, 5200).as_deref(), Some("5200"));
        assert_eq!(encode_eos_prop("av", "f2.8", true), Some((EOS_DPC_APERTURE, 0x20)));
        assert_eq!(encode_eos_prop("tv", "1/250", true), Some((EOS_DPC_SHUTTER, 0x78)));
        assert_eq!(encode_eos_prop("iso", "800", true), Some((EOS_DPC_ISO, 0x60)));
        assert_eq!(
            encode_eos_prop("shootingMode", "Fv", true),
            Some((EOS_DPC_SHOOTING_MODE_DIAL, 0x37))
        );
        assert_eq!(
            encode_eos_prop("colorTemp", "5600K", true),
            Some((EOS_DPC_COLOR_TEMP, 5600))
        );
    }

    #[test]
    fn extracts_jpeg_from_prefixed_evf_buffer() {
        let raw = vec![0x00, 0x01, 0x02, 0xFF, 0xD8, 0xAA, 0xBB, 0xFF, 0xD9, 0x00];
        assert_eq!(
            extract_jpeg_slice(&raw),
            Some(&[0xFF, 0xD8, 0xAA, 0xBB, 0xFF, 0xD9][..])
        );
    }

    #[test]
    #[ignore]
    fn live_wpd_probe_readonly() {
        let cams = discover_wpd_cameras();
        println!("WPD discovered: {:?}", cams);
        if let Some(cam) = cams.first() {
            let (handle, state) =
                WpdCameraHandle::connect(cam.endpoint.clone()).expect("WPD connect failed");
            println!("Connected: {:?} liveView={}", state.device.as_ref().map(|d| &d.name), state.live_view_active);
            let lv = handle.toggle_liveview(true);
            println!("toggle_liveview(true) = {:?}", lv);
            for i in 0..5 {
                let frame = handle.liveview_frame();
                match &frame {
                    Ok(b) => println!("frame {} -> Ok({} bytes), soi={:?}", i, b.len(), b.get(0..2)),
                    Err(e) => println!("frame {} -> Err({})", i, e),
                }
                thread::sleep(Duration::from_millis(150));
            }
            println!("toggle_liveview(false) = {:?}", handle.toggle_liveview(false));
            handle.shutdown();
        }
    }
}

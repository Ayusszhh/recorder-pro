use crate::audio::{LiveRecorder, PlaybackEngine, PlaybackSnapshot, RecordConfig, RecordingHandle, PLAY_RATE};
use crate::ffmpeg::*;
use crate::ops::*;
use crate::settings::*;
use cpal::traits::{DeviceTrait, HostTrait};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::State;

// ---------------------------------------------------------------------------
// Windows helpers (sleep lock, clipboard, CPU meter)
// ---------------------------------------------------------------------------

#[derive(Default)]
pub struct CpuSample {
    idle: u64,
    kernel: u64,
    user: u64,
    last_pct: f32,
}

#[cfg(windows)]
mod win {
    use super::CpuSample;
    use std::ffi::c_void;

    #[repr(C)]
    struct FileTime {
        low: u32,
        high: u32,
    }
    fn ft(v: FileTime) -> u64 {
        ((v.high as u64) << 32) | v.low as u64
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemTimes(idle: *mut FileTime, kernel: *mut FileTime, user: *mut FileTime) -> i32;
        fn SetThreadExecutionState(flags: u32) -> u32;
        fn GlobalAlloc(flags: u32, bytes: usize) -> *mut c_void;
        fn GlobalLock(mem: *mut c_void) -> *mut c_void;
        fn GlobalUnlock(mem: *mut c_void) -> i32;
        fn GlobalFree(mem: *mut c_void) -> *mut c_void;
    }
    #[link(name = "user32")]
    extern "system" {
        fn OpenClipboard(hwnd: *mut c_void) -> i32;
        fn EmptyClipboard() -> i32;
        fn SetClipboardData(format: u32, mem: *mut c_void) -> *mut c_void;
        fn CloseClipboard() -> i32;
    }

    pub fn keep_awake(on: bool) {
        // ES_CONTINUOUS | ES_SYSTEM_REQUIRED
        unsafe {
            SetThreadExecutionState(if on { 0x80000001 } else { 0x80000000 });
        }
    }

    pub fn cpu_percent(sample: &mut CpuSample) -> f32 {
        let (mut i, mut k, mut u) = (FileTime { low: 0, high: 0 }, FileTime { low: 0, high: 0 }, FileTime { low: 0, high: 0 });
        let ok = unsafe { GetSystemTimes(&mut i, &mut k, &mut u) } != 0;
        if !ok {
            return sample.last_pct;
        }
        let (i, k, u) = (ft(i), ft(k), ft(u));
        if sample.kernel == 0 && sample.user == 0 {
            sample.idle = i;
            sample.kernel = k;
            sample.user = u;
            return 0.0;
        }
        let di = i.saturating_sub(sample.idle);
        let dk = k.saturating_sub(sample.kernel);
        let du = u.saturating_sub(sample.user);
        sample.idle = i;
        sample.kernel = k;
        sample.user = u;
        let total = dk + du;
        if total == 0 {
            return sample.last_pct;
        }
        let busy = total.saturating_sub(di) as f32;
        let pct = (busy / total as f32 * 100.0).clamp(0.0, 100.0);
        sample.last_pct = pct;
        pct
    }

    pub fn clipboard_set(text: &str) -> Result<(), String> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes = wide.len() * 2;
        unsafe {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                return Err("Cannot open clipboard.".into());
            }
            EmptyClipboard();
            let mem = GlobalAlloc(0x0002, bytes); // GMEM_MOVEABLE
            if mem.is_null() {
                CloseClipboard();
                return Err("Cannot allocate clipboard memory.".into());
            }
            let ptr = GlobalLock(mem) as *mut u16;
            if ptr.is_null() {
                GlobalFree(mem);
                CloseClipboard();
                return Err("Cannot lock clipboard memory.".into());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
            GlobalUnlock(mem);
            // CF_UNICODETEXT = 13
            if SetClipboardData(13, mem).is_null() {
                GlobalFree(mem);
                CloseClipboard();
                return Err("Cannot set clipboard text.".into());
            }
            CloseClipboard();
        }
        Ok(())
    }
}

#[cfg(target_os = "android")]
mod win {
    use super::CpuSample;
    pub fn keep_awake(on: bool) {
        crate::android::keep_awake(on);
    }
    pub fn cpu_percent(_sample: &mut CpuSample) -> f32 {
        0.0
    }
    pub fn clipboard_set(text: &str) -> Result<(), String> {
        crate::android::clipboard_set(text)
    }
}

#[cfg(not(any(windows, target_os = "android")))]
mod win {
    use super::CpuSample;
    pub fn keep_awake(_on: bool) {}
    pub fn cpu_percent(_sample: &mut CpuSample) -> f32 {
        0.0
    }
    pub fn clipboard_set(_text: &str) -> Result<(), String> {
        Err("Clipboard is only supported on Windows and Android.".into())
    }
}

pub fn set_clipboard_text(text: &str) -> Result<(), String> {
    win::clipboard_set(text)
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct OperationInfo {
    pub kind: String,
    pub label: String,
    pub progress: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlaybackStatus {
    pub playing: bool,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub timeline_ms: u64,
    pub ratio: f64,
    pub loaded: bool,
    pub path: Option<String>,
    pub loop_sel: bool,
    pub invert: bool,
    pub sel_start_ms: u64,
    pub sel_end_ms: u64,
    pub backing: bool,
    pub volume_pct: f64,
}

impl From<PlaybackSnapshot> for PlaybackStatus {
    fn from(s: PlaybackSnapshot) -> Self {
        Self {
            playing: s.playing,
            position_ms: s.source_position_ms,
            duration_ms: s.duration_ms,
            timeline_ms: s.timeline_ms,
            ratio: s.ratio,
            loaded: s.loaded,
            path: s.path,
            loop_sel: s.loop_sel,
            invert: s.invert,
            sel_start_ms: s.sel_start_ms,
            sel_end_ms: s.sel_end_ms,
            backing: s.backing,
            volume_pct: 100.0,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AppStatus {
    pub mode: String,
    pub recording: bool,
    pub previewing: bool,
    pub paused: bool,
    pub saving: bool,
    pub loading: bool,
    pub stretch_busy: bool,
    pub elapsed_ms: u64,
    pub live_peaks: Vec<f32>,
    pub peak_db: f32,
    pub rms_db: f32,
    pub playback: PlaybackStatus,
    pub operation: Option<OperationInfo>,
    pub backing_track: Option<String>,
    pub input_device: String,
    pub output_device: String,
    pub cpu: f32,
    pub recovered: Vec<String>,
    pub time_limit_ms: u64,
    pub ffmpeg_ok: bool,
}

pub struct AppState {
    pub app_data: PathBuf,
    pub cache_dir: PathBuf,
    pub ffmpeg: PathBuf,
    pub settings_path: PathBuf,
    pub settings: Mutex<SettingsMap>,
    pub playback: PlaybackEngine,
    pub recorder: Mutex<Option<RecordingHandle>>,
    pub rec_meta: Mutex<Option<RecMeta>>,
    pub live: Arc<LiveRecorder>,
    pub saving: AtomicBool,
    pub loading: AtomicBool,
    pub stretch_busy: AtomicBool,
    pub stretch_gen: AtomicU64,
    pub load_gen: AtomicU64,
    pub op: Mutex<Option<OperationInfo>>,
    pub op_cancel: Arc<AtomicBool>,
    pub duration_cache: Mutex<HashMap<String, (i64, u64, u64)>>,
    pub recovered: Mutex<Vec<String>>,
    pub backing_track: Mutex<Option<String>>,
    pub cpu: Mutex<CpuSample>,
    pub input_hint: Mutex<String>,
    pub output_hint: Mutex<String>,
}

impl AppState {
    pub fn new(app_data: PathBuf, cache_dir: PathBuf, ffmpeg: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&app_data).map_err(|e| format!("Cannot create app data folder: {}", e))?;
        fs::create_dir_all(&cache_dir).map_err(|e| format!("Cannot create cache folder: {}", e))?;
        fs::create_dir_all(cache_dir.join("peaks")).ok();
        fs::create_dir_all(cache_dir.join("work")).ok();
        let settings_path = app_data.join("settings.json");
        let settings = load_settings(&settings_path, &app_data);
        let backing = {
            let s = get_str(&settings, "backing_track", "");
            if !s.is_empty() && Path::new(&s).is_file() { Some(s) } else { None }
        };
        let host = cpal::default_host();
        let saved_input = get_str(&settings, "pref_input_device", "");
        let input_names: Vec<String> = host.input_devices().map(|it| it.filter_map(|d| d.name().ok()).collect()).unwrap_or_default();
        let input_hint = if !saved_input.trim().is_empty() && input_names.iter().any(|n| n == &saved_input) {
            saved_input
        } else {
            host.default_input_device().and_then(|d| d.name().ok()).unwrap_or_else(|| "Default microphone".into())
        };
        let output_hint = host.default_output_device().and_then(|d| d.name().ok()).unwrap_or_else(|| "Default output".into());
        let st = Self {
            app_data,
            cache_dir,
            ffmpeg,
            settings_path,
            settings: Mutex::new(settings),
            playback: PlaybackEngine::new(),
            recorder: Mutex::new(None),
            rec_meta: Mutex::new(None),
            live: Arc::new(LiveRecorder::new()),
            saving: AtomicBool::new(false),
            loading: AtomicBool::new(false),
            stretch_busy: AtomicBool::new(false),
            stretch_gen: AtomicU64::new(0),
            load_gen: AtomicU64::new(0),
            op: Mutex::new(None),
            op_cancel: Arc::new(AtomicBool::new(false)),
            duration_cache: Mutex::new(HashMap::new()),
            recovered: Mutex::new(Vec::new()),
            backing_track: Mutex::new(backing),
            cpu: Mutex::new(CpuSample::default()),
            input_hint: Mutex::new(input_hint),
            output_hint: Mutex::new(output_hint),
        };
        st.recover_interrupted();
        st.save_settings();
        Ok(st)
    }

    pub fn save_settings(&self) {
        let value = {
            let m = self.settings.lock().unwrap();
            Value::Object(m.clone())
        };
        let tmp = self.settings_path.with_extension("json.tmp");
        if let Ok(text) = serde_json::to_string_pretty(&value) {
            if fs::write(&tmp, text).is_ok() {
                let _ = fs::rename(&tmp, &self.settings_path);
            }
        }
    }

    pub fn current_folder_path(&self) -> PathBuf {
        let m = self.settings.lock().unwrap().clone();
        if let Some(p) = current_folder(&m, &self.app_data) {
            if p.is_dir() {
                return p;
            }
        }
        let folders = folders_from_settings(&m, &self.app_data);
        let fallback = folders.first().map(|f| PathBuf::from(&f.path)).unwrap_or_else(|| self.app_data.join("Recordings"));
        let _ = fs::create_dir_all(&fallback);
        let mut guard = self.settings.lock().unwrap();
        guard.insert("current_folder".into(), json!(fallback.to_string_lossy()));
        drop(guard);
        self.save_settings();
        fallback
    }

    fn recover_interrupted(&self) {
        let mut recovered: Vec<String> = Vec::new();
        let folder = self.current_folder_path();
        let rd = match fs::read_dir(&self.cache_dir) {
            Ok(r) => r,
            Err(_) => return,
        };
        for entry in rd.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with("rec_") && name.to_lowercase().ends_with(".wav") {
                let dur = probe_duration_ms(&self.ffmpeg, &path);
                let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
                if dur >= 100 && size > 44 {
                    let stem = format!("recovered_{}", chrono::Local::now().format("%Y%m%d_%H%M%S"));
                    let target = unique_path(&folder, &stem, "wav");
                    let _ = fs::create_dir_all(&folder);
                    let moved = fs::rename(&path, &target).or_else(|_| fs::copy(&path, &target).map(|_| ()).and_then(|_| fs::remove_file(&path)));
                    if moved.is_ok() {
                        recovered.push(target.to_string_lossy().to_string());
                    }
                } else {
                    let _ = fs::remove_file(&path);
                }
            } else if name.starts_with("work_") || name.starts_with("stretch_") || name.starts_with("meta_") || name.starts_with("meta_bak_") || name.starts_with("preview_") || name.starts_with("cover_probe_") {
                let _ = fs::remove_file(&path);
            }
        }
        *self.recovered.lock().unwrap() = recovered;
    }
}

struct BoolFlagGuard<'a> {
    flag: &'a AtomicBool,
}
impl<'a> BoolFlagGuard<'a> {
    fn new(flag: &'a AtomicBool) -> Self {
        flag.store(true, Ordering::SeqCst);
        Self { flag }
    }
}
impl Drop for BoolFlagGuard<'_> {
    fn drop(&mut self) {
        self.flag.store(false, Ordering::SeqCst);
    }
}

pub(crate) struct OpGuard<'a> {
    pub state: &'a AppState,
}
impl Drop for OpGuard<'_> {
    fn drop(&mut self) {
        *self.state.op.lock().unwrap() = None;
        self.state.op_cancel.store(false, Ordering::SeqCst);
    }
}

pub(crate) fn begin_op<'a>(state: &'a AppState, kind: &str, label: String) -> Result<OpGuard<'a>, String> {
    if state.saving.load(Ordering::SeqCst) {
        return Err("A recording is still being saved.".into());
    }
    let mut op = state.op.lock().unwrap();
    if op.is_some() {
        return Err("Another operation is already running.".into());
    }
    state.op_cancel.store(false, Ordering::SeqCst);
    *op = Some(OperationInfo { kind: kind.to_string(), label, progress: 0.0 });
    Ok(OpGuard { state })
}

// ---------------------------------------------------------------------------
// Markers persistence
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Marker {
    pub id: String,
    pub time_ms: u64,
    #[serde(default = "half")]
    pub vertical: f32,
    #[serde(default)]
    pub text: String,
    #[serde(default = "yes")]
    pub movable: bool,
}
fn half() -> f32 {
    0.5
}
fn yes() -> bool {
    true
}

fn markers_path(state: &AppState) -> PathBuf {
    state.app_data.join("markers.json")
}

pub(crate) fn marker_key(path: &str) -> String {
    // Build a stable key that does not depend on the file still existing (rename/cut/delete
    // transfer markers after the original path is gone). Canonicalize the parent folder only
    // and strip the Windows verbatim prefix so existing markers stay reachable.
    let p = PathBuf::from(path);
    let abs = if p.is_absolute() { p.clone() } else { std::env::current_dir().unwrap_or_default().join(&p) };
    let joined = match (abs.parent(), abs.file_name()) {
        (Some(parent), Some(name)) => {
            let par = fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
            par.join(name)
        }
        _ => abs.clone(),
    };
    let raw = joined.to_string_lossy().to_string();
    let mut s = raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string();
    if cfg!(windows) { s = s.to_lowercase(); }
    s
}

pub(crate) fn load_marker_map(state: &AppState) -> HashMap<String, Vec<Marker>> {
    fs::read_to_string(markers_path(state)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

pub(crate) fn save_marker_map(state: &AppState, map: &HashMap<String, Vec<Marker>>) {
    if let Ok(text) = serde_json::to_string_pretty(map) {
        let _ = fs::write(markers_path(state), text);
    }
}

pub(crate) fn markers_after_rename(state: &AppState, old: &str, new: &str) {
    let mut map = load_marker_map(state);
    let ok = marker_key(old);
    let nk = marker_key(new);
    if let Some(v) = map.remove(&ok) {
        map.insert(nk, v);
        save_marker_map(state, &map);
    }
}

pub(crate) fn markers_after_copy(state: &AppState, src: &str, dst: &str, remove_old: bool) {
    let mut map = load_marker_map(state);
    let ok = marker_key(src);
    let nk = marker_key(dst);
    if let Some(v) = map.get(&ok).cloned() {
        map.insert(nk, v);
        if remove_old {
            map.remove(&ok);
        }
        save_marker_map(state, &map);
    }
}

pub(crate) fn markers_after_delete(state: &AppState, path: &str) {
    let mut map = load_marker_map(state);
    let ok = marker_key(path);
    if map.remove(&ok).is_some() {
        save_marker_map(state, &map);
    }
}

// ---------------------------------------------------------------------------
// Waveform, peaks and file listings
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PeakCache {
    peaks: Vec<f32>,
    duration_ms: u64,
    sample_rate: u32,
    channels: u16,
    size: u64,
    mtime_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct WaveformInfo {
    pub peaks: Vec<f32>,
    pub duration_ms: u64,
    pub sample_rate: u32,
    pub channels: u16,
    pub cached: bool,
}

fn file_identity(path: &Path) -> (i64, u64) {
    let meta = fs::metadata(path).ok();
    let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    (mtime, size)
}

fn peaks_cache_path(state: &AppState, path: &Path, mtime: i64, size: u64) -> PathBuf {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    path.to_string_lossy().to_lowercase().hash(&mut h);
    mtime.hash(&mut h);
    size.hash(&mut h);
    state.cache_dir.join("peaks").join(format!("{:016x}.json", h.finish()))
}

fn parse_audio_stream_info(text: &str) -> (u32, u16) {
    let mut rate = 0u32;
    let mut channels = 0u16;
    for line in text.lines() {
        if line.contains("Audio:") {
            for (i, tok) in line.split_whitespace().enumerate() {
                let _ = i;
                if tok == "Hz," || tok == "Hz" {
                    // handled below
                }
            }
            let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
            for p in &parts {
                if let Some(num) = p.split_whitespace().find(|w| w.chars().all(|c| c.is_ascii_digit()) && !w.is_empty()) {
                    if let Ok(v) = num.parse::<u32>() {
                        if v >= 4000 && rate == 0 {
                            rate = v;
                        }
                    }
                }
            }
            for p in &parts {
                let pl = p.to_lowercase();
                if pl.contains("mono") {
                    channels = 1;
                } else if pl.contains("stereo") || pl.contains("2 channels") || pl.contains("5.1") {
                    channels = 2;
                }
            }
            break;
        }
    }
    (rate, channels)
}

#[tauri::command(async)]
pub fn get_waveform(state: State<'_, AppState>, path: String) -> Result<WaveformInfo, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File not found.".into());
    }
    let (mtime, size) = file_identity(&p);
    let cache_path = peaks_cache_path(&state, &p, mtime, size);
    if let Ok(text) = fs::read_to_string(&cache_path) {
        if let Ok(pc) = serde_json::from_str::<PeakCache>(&text) {
            if pc.size == size && pc.mtime_ms == mtime && !pc.peaks.is_empty() {
                return Ok(WaveformInfo { peaks: pc.peaks, duration_ms: pc.duration_ms, sample_rate: pc.sample_rate, channels: pc.channels, cached: true });
            }
        }
    }
    let (probe_rate, probe_channels) = parse_audio_stream_info(&probe_output(&state.ffmpeg, &p));
    let (peaks, duration_ms) = compute_peaks(&state.ffmpeg, &p, 1800)?;
    let pc = PeakCache {
        peaks: peaks.clone(),
        duration_ms,
        sample_rate: if probe_rate > 0 { probe_rate } else { 44100 },
        channels: if probe_channels > 0 { probe_channels } else { 2 },
        size,
        mtime_ms: mtime,
    };
    let _ = fs::create_dir_all(state.cache_dir.join("peaks"));
    if let Ok(text) = serde_json::to_string(&pc) {
        let _ = fs::write(&cache_path, text);
    }
    Ok(WaveformInfo { peaks, duration_ms, sample_rate: pc.sample_rate, channels: pc.channels, cached: false })
}

#[derive(Debug, Clone, Serialize)]
pub struct FileListing {
    pub folder: Option<Folder>,
    pub folders: Vec<Folder>,
    pub current_path: String,
    pub entries: Vec<FileEntry>,
    pub sort: String,
    pub exists: bool,
}

fn sort_entries(entries: &mut [FileEntry], sort: &str) {
    match sort {
        "name_asc" => entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase())),
        "name_desc" => entries.sort_by(|a, b| b.name.to_lowercase().cmp(&a.name.to_lowercase())),
        "date_asc" => entries.sort_by_key(|e| e.modified_ms),
        "size_asc" => entries.sort_by_key(|e| e.size),
        "size_desc" => entries.sort_by(|a, b| b.size.cmp(&a.size)),
        _ => entries.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms)),
    }
}

#[tauri::command(async)]
pub fn list_files(state: State<'_, AppState>) -> Result<FileListing, String> {
    let folder_path = state.current_folder_path();
    let settings = state.settings.lock().unwrap().clone();
    let folders = folders_from_settings(&settings, &state.app_data);
    let current = current_folder_entry(&settings, &state.app_data);
    let sort = get_str(&settings, "sortvalue", &get_str(&settings, "pref_sort", "date_desc"));
    let mut entries: Vec<FileEntry> = Vec::new();
    let mut pending: Vec<(usize, PathBuf, i64, u64)> = Vec::new();
    if let Ok(rd) = fs::read_dir(&folder_path) {
        for ent in rd.flatten() {
            let p = ent.path();
            let md = match ent.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            if !md.is_file() {
                continue;
            }
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
            if !is_media_ext(&ext) {
                continue;
            }
            let name = ent.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || name.starts_with('~') {
                continue;
            }
            let stem = p.file_stem().and_then(|e| e.to_str()).unwrap_or("").to_string();
            let mtime = md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
            let size = md.len();
            let key = p.to_string_lossy().to_lowercase();
            let cache = state.duration_cache.lock().unwrap().get(&key).cloned();
            let duration_ms = match cache {
                Some((mt, sz, dur)) if mt == mtime && sz == size => dur,
                _ => {
                    pending.push((entries.len(), p.clone(), mtime, size));
                    0
                }
            };
            entries.push(FileEntry { name, stem, path: p.to_string_lossy().to_string(), size, modified_ms: mtime, ext: ext.clone(), duration_ms, is_video: codec_is_video(&ext) });
        }
    }
    if !pending.is_empty() {
        let ffmpeg = state.ffmpeg.clone();
        let chunk_size = pending.len().div_ceil(8).max(1);
        let results: Arc<Mutex<Vec<(usize, u64)>>> = Arc::new(Mutex::new(Vec::with_capacity(pending.len())));
        std::thread::scope(|scope| {
            for wave in pending.chunks(chunk_size) {
                let handles: Vec<_> = wave
                    .iter()
                    .map(|(idx, p, _, _)| {
                        let ff = ffmpeg.clone();
                        let path = p.clone();
                        let idx = *idx;
                        scope.spawn(move || (idx, probe_duration_ms(&ff, &path)))
                    })
                    .collect();
                for h in handles {
                    if let Ok(pair) = h.join() {
                        results.lock().unwrap().push(pair);
                    }
                }
            }
        });
        let mut cache = state.duration_cache.lock().unwrap();
        for ((idx, _p, mt, sz), dur) in pending.iter().zip(
            // lookup by index through results
            pending.iter().map(|(idx, _, _, _)| {
                let r = results.lock().unwrap();
                let d = r.iter().find(|(i, _)| i == idx).map(|(_, d)| *d).unwrap_or(0);
                d
            }),
        ) {
            let _ = idx;
            if let Some(e) = entries.get_mut(*idx) {
                e.duration_ms = dur;
            }
            let key = entries.get(*idx).map(|e| e.path.to_lowercase()).unwrap_or_default();
            cache.insert(key, (*mt, *sz, dur));
        }
        let _ = results;
    }
    sort_entries(&mut entries, &sort);
    Ok(FileListing {
        folder: current,
        folders,
        current_path: folder_path.to_string_lossy().to_string(),
        entries,
        sort,
        exists: folder_path.is_dir(),
    })
}

// ---------------------------------------------------------------------------
// Bootstrap / settings / folders
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct Bootstrap {
    pub settings: SettingsMap,
    pub folders: Vec<Folder>,
    pub current_folder: Option<Folder>,
    pub recovered: Vec<String>,
    pub ffmpeg_ok: bool,
    pub app_version: String,
    pub app_data: String,
    pub cache_dir: String,
    pub input_hint: String,
    pub output_hint: String,
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
}

#[tauri::command]
pub fn get_bootstrap(state: State<'_, AppState>) -> Result<Bootstrap, String> {
    // Keep the main-storage folder in sync with the current "All files access" state at startup.
    #[cfg(target_os = "android")]
    if sync_main_storage(&state) {
        state.save_settings();
    }
    let settings = state.settings.lock().unwrap().clone();
    let folders = folders_from_settings(&settings, &state.app_data);
    let current = current_folder_entry(&settings, &state.app_data);
    let host = cpal::default_host();
    let inputs: Vec<String> = host.input_devices().map(|it| it.filter_map(|d| d.name().ok()).collect()).unwrap_or_default();
    let outputs: Vec<String> = host.output_devices().map(|it| it.filter_map(|d| d.name().ok()).collect()).unwrap_or_default();
    Ok(Bootstrap {
        settings,
        folders,
        current_folder: current,
        recovered: state.recovered.lock().unwrap().clone(),
        ffmpeg_ok: state.ffmpeg.is_file() || which_ok(&state.ffmpeg),
        app_version: env!("CARGO_PKG_VERSION").into(),
        app_data: state.app_data.to_string_lossy().to_string(),
        cache_dir: state.cache_dir.to_string_lossy().to_string(),
        input_hint: state.input_hint.lock().unwrap().clone(),
        output_hint: state.output_hint.lock().unwrap().clone(),
        inputs,
        outputs,
    })
}

fn which_ok(p: &Path) -> bool {
    hidden_command(p).arg("-version").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
}

#[derive(Debug, Clone, Serialize)]
pub struct InputDevices {
    pub devices: Vec<String>,
    pub default_name: String,
    pub selected: String,
    pub active: String,
    pub using_default: bool,
}

fn scan_input_devices(state: &AppState) -> InputDevices {
    let host = cpal::default_host();
    let mut devices: Vec<String> = Vec::new();
    if let Ok(list) = host.input_devices() {
        for d in list {
            if let Ok(name) = d.name() {
                if !name.trim().is_empty() && !devices.iter().any(|n| n == &name) {
                    devices.push(name);
                }
            }
        }
    }
    let default_name = host
        .default_input_device()
        .and_then(|d| d.name().ok())
        .filter(|n| !n.trim().is_empty())
        .or_else(|| devices.first().cloned())
        .unwrap_or_default();
    let saved = get_str(&state.settings.lock().unwrap(), "pref_input_device", "");
    let using_default = saved.trim().is_empty() || !devices.iter().any(|n| n == &saved);
    let selected = if !using_default {
        saved
    } else if !default_name.is_empty() {
        default_name.clone()
    } else {
        devices.first().cloned().unwrap_or_default()
    };
    let recording = state.recorder.lock().unwrap().is_some();
    let live_name = if recording { state.live.input_device.lock().unwrap().clone() } else { String::new() };
    let idle_name = if selected.is_empty() { default_name.clone() } else { selected.clone() };
    let active = if !live_name.is_empty() { live_name } else { idle_name.clone() };
    if !recording {
        // Idle: the status hint should show what the next take will use (saved preference,
        // or the system default when that preference is gone).
        *state.input_hint.lock().unwrap() = idle_name;
    }
    InputDevices { devices, default_name, selected, active, using_default }
}

#[tauri::command]
pub fn list_input_devices(state: State<'_, AppState>) -> InputDevices {
    scan_input_devices(&state)
}

#[tauri::command]
pub fn set_input_device(state: State<'_, AppState>, name: String) -> Result<InputDevices, String> {
    let info = scan_input_devices(&state);
    // An empty name clears the preference so the system default is always followed.
    let chosen = if name.trim().is_empty() {
        String::new()
    } else {
        match info.devices.iter().find(|n| n.as_str() == name.as_str()).cloned() {
            Some(n) => n,
            None => return Err("That microphone is no longer available. Rescan and choose another input.".into()),
        }
    };
    {
        let mut s = state.settings.lock().unwrap();
        s.insert("pref_input_device".into(), json!(chosen));
    }
    state.save_settings();
    // The hint always tracks the choice for the next take. While recording, the active
    // handle keeps its device (status and scans prefer the live device name).
    let hint = if chosen.is_empty() {
        if info.default_name.is_empty() { "Default microphone".into() } else { info.default_name.clone() }
    } else {
        chosen.clone()
    };
    *state.input_hint.lock().unwrap() = hint;
    Ok(scan_input_devices(&state))
}

#[tauri::command]
pub fn set_settings(state: State<'_, AppState>, patch: Map<String, Value>) -> Result<SettingsMap, String> {
    let mut guard = state.settings.lock().unwrap();
    let mut main_auto_touched = false;
    for (k, v) in patch {
        if k == "folders" || k == "current_folder" {
            continue;
        }
        if k == "pref_main_auto" {
            main_auto_touched = true;
        }
        guard.insert(k, v);
    }
    drop(guard);
    if main_auto_touched {
        // Turning "record directly in main storage" on or off also switches the recording folder.
        sync_main_storage(&state);
    }
    state.save_settings();
    Ok(state.settings.lock().unwrap().clone())
}

#[tauri::command]
pub fn clear_recovered(state: State<'_, AppState>) {
    state.recovered.lock().unwrap().clear();
}

#[tauri::command]
pub fn select_folder(state: State<'_, AppState>, folder_id: String) -> Result<Folder, String> {
    let mut guard = state.settings.lock().unwrap();
    let folders = folders_from_settings(&guard, &state.app_data);
    let f = folders.into_iter().find(|f| f.id == folder_id || f.path == folder_id).ok_or_else(|| "Folder not found.".to_string())?;
    fs::create_dir_all(&f.path).map_err(|e| format!("Cannot open folder: {}", e))?;
    guard.insert("current_folder".into(), json!(f.path));
    let limit = match f.kind.as_str() {
        "internal" => Some(1),
        "external" => Some(2),
        "music" => Some(3),
        "recordings" => Some(4),
        _ => None,
    };
    if let Some(l) = limit {
        guard.insert("pref_limit_to_sdcard_new".into(), json!(l));
    }
    // Choosing the main storage folder means "record directly there"; choosing any other folder
    // means new recordings go to that folder instead.
    if f.kind == "main" {
        guard.insert("pref_main_auto".into(), json!(true));
    } else if get_bool(&guard, "pref_main_auto", true) && guard.get("pref_main_tree").and_then(|v| v.as_str()).map(|s| !s.trim().is_empty()).unwrap_or(false) {
        guard.insert("pref_main_auto".into(), json!(false));
    }
    drop(guard);
    state.save_settings();
    Ok(f)
}

#[tauri::command(async)]
pub fn add_folder(state: State<'_, AppState>) -> Result<Option<Folder>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        return Err("Adding custom folders is not available in the Android build. Use the built-in folders.".into());
    }
    #[cfg(not(target_os = "android"))]
    let picked = rfd::FileDialog::new().set_title("Choose a folder for recordings").pick_folder();
    #[cfg(target_os = "android")]
    let picked: Option<PathBuf> = None;
    let Some(path) = picked else { return Ok(None) };
    let path_s = path.to_string_lossy().to_string();
    let mut guard = state.settings.lock().unwrap();
    let mut folders = folders_from_settings(&guard, &state.app_data);
    if let Some(existing) = folders.iter().find(|f| f.path.eq_ignore_ascii_case(&path_s)).cloned() {
        guard.insert("current_folder".into(), json!(existing.path));
        drop(guard);
        state.save_settings();
        return Ok(Some(existing));
    }
    let name = path.file_name().and_then(|n| n.to_str()).map(|s| s.to_string()).unwrap_or_else(|| path_s.clone());
    let folder = Folder { id: format!("custom_{}", stamp_nanos()), name, path: path_s.clone(), kind: "custom".into(), removable: true };
    folders.push(folder.clone());
    guard.insert("folders".into(), serde_json::to_value(&folders).unwrap_or(Value::Null));
    guard.insert("current_folder".into(), json!(path_s));
    drop(guard);
    state.save_settings();
    Ok(Some(folder))
}

#[tauri::command]
pub fn remove_folder(state: State<'_, AppState>, folder_id: String) -> Result<Vec<Folder>, String> {
    let mut guard = state.settings.lock().unwrap();
    let mut folders = folders_from_settings(&guard, &state.app_data);
    let target = folders.iter().find(|f| f.id == folder_id).cloned().ok_or_else(|| "Folder not found.".to_string())?;
    if !target.removable {
        return Err("Built-in folders cannot be removed.".into());
    }
    folders.retain(|f| f.id != folder_id);
    let cur = get_str(&guard, "current_folder", "");
    if cur == target.path {
        let kind = match get_i64(&guard, "pref_limit_to_sdcard_new", 3) {
            1 => "internal",
            2 => "external",
            3 => "music",
            _ => "recordings",
        };
        let next = folders.iter().find(|f| f.kind == kind).or_else(|| folders.first()).map(|f| f.path.clone()).unwrap_or_default();
        guard.insert("current_folder".into(), json!(next));
    }
    guard.insert("folders".into(), serde_json::to_value(&folders).unwrap_or(Value::Null));
    drop(guard);
    state.save_settings();
    Ok(folders)
}

#[tauri::command]
pub fn go_home_folder(state: State<'_, AppState>) -> Result<Folder, String> {
    let mut guard = state.settings.lock().unwrap();
    let folders = folders_from_settings(&guard, &state.app_data);
    let kind = match get_i64(&guard, "pref_limit_to_sdcard_new", 3) {
        1 => "internal",
        2 => "external",
        3 => "music",
        _ => "recordings",
    };
    let f = folders.iter().find(|f| f.kind == kind).or_else(|| folders.first()).cloned().ok_or_else(|| "No folder available.".to_string())?;
    fs::create_dir_all(&f.path).map_err(|e| format!("Cannot open folder: {}", e))?;
    guard.insert("current_folder".into(), json!(f.path));
    // Picking the location in Settings means built-in folders, so direct main-storage recording stops.
    guard.insert("pref_main_auto".into(), json!(false));
    drop(guard);
    state.save_settings();
    Ok(f)
}

/* ------------------------------ Android main storage (shared folder) ------------------------------ */

#[derive(Debug, Serialize)]
pub struct MainPickInfo {
    pub status: String,
    pub uri: String,
    pub name: String,
    pub path: String,
    pub error: String,
}

#[derive(Debug, Serialize)]
pub struct MainStorageInfo {
    pub uri: String,
    pub name: String,
    pub path: String,
    /// Absolute filesystem path of the chosen folder when it lives on this device's shared storage.
    pub fs: String,
    pub auto: bool,
    /// True when the app has "All files access" and can write straight into `fs`.
    pub access: bool,
    /// True when new recordings are written directly into the chosen folder (no library copy, no copy step).
    pub direct: bool,
    pub picking: bool,
    /// One-shot result of the last folder picker (chosen / cancelled / error).
    pub pick: Option<MainPickInfo>,
}

/// True when the app can read/write shared folders by filesystem path (Android 11+ "All files access").
fn file_access_ok() -> bool {
    #[cfg(target_os = "android")]
    {
        crate::android::has_all_files_access()
    }
    #[cfg(not(target_os = "android"))]
    {
        false
    }
}

/// The built-in folder selected by the "Recording location" preference.
fn builtin_location_folder(m: &SettingsMap, app_data: &Path) -> Option<Folder> {
    let folders = folders_from_settings(m, app_data);
    let kind = match get_i64(m, "pref_limit_to_sdcard_new", 3) {
        1 => "internal",
        2 => "external",
        3 => "music",
        _ => "recordings",
    };
    folders.iter().find(|f| f.kind == kind).or_else(|| folders.iter().find(|f| f.kind != "main")).cloned()
}

/// Keeps the library folder list and the current folder in sync with the main-storage setting:
/// - folder chosen + All files access: the shared folder becomes a library folder ("Main storage")
///   and, while "record directly" is on, the current recording folder - so recordings are written
///   straight into it with no second copy.
/// - access missing or no folder: the "Main storage" folder entry is removed again.
/// Returns true when the settings were changed (the caller saves them).
fn sync_main_storage(state: &AppState) -> bool {
    let access = file_access_ok();
    let mut guard = state.settings.lock().unwrap();
    let mut changed = false;
    // Backfill the filesystem path for folders chosen before direct storage existed.
    #[cfg(target_os = "android")]
    {
        let tree0 = get_str(&guard, "pref_main_tree", "");
        let fs0 = get_str(&guard, "pref_main_fs", "");
        if !tree0.trim().is_empty() && fs0.trim().is_empty() {
            let derived = crate::android::tree_fs_path(&tree0);
            if !derived.trim().is_empty() {
                guard.insert("pref_main_fs".into(), json!(derived));
                changed = true;
            }
        }
    }
    let tree = get_str(&guard, "pref_main_tree", "");
    let fs_path = get_str(&guard, "pref_main_fs", "").trim_end_matches('/').to_string();
    let auto = get_bool(&guard, "pref_main_auto", true);
    let direct = !tree.trim().is_empty() && !fs_path.trim().is_empty() && access;
    let mut folders = folders_from_settings(&guard, &state.app_data);
    let had_main = folders.iter().any(|f| f.id == "main" || f.kind == "main");
    let cur = get_str(&guard, "current_folder", "");
    if direct {
        if !Path::new(&fs_path).is_dir() {
            let _ = fs::create_dir_all(&fs_path);
        }
        if let Some(f) = folders.iter_mut().find(|f| f.id == "main" || f.kind == "main") {
            if f.path != fs_path || f.kind != "main" || f.name != "Main storage" || f.removable {
                f.path = fs_path.clone();
                f.kind = "main".into();
                f.name = "Main storage".into();
                f.removable = false;
                changed = true;
            }
        } else {
            folders.push(Folder { id: "main".into(), name: "Main storage".into(), path: fs_path.clone(), kind: "main".into(), removable: false });
            changed = true;
        }
        if changed {
            guard.insert("folders".into(), serde_json::to_value(&folders).unwrap_or(Value::Null));
        }
        if auto {
            if cur != fs_path {
                guard.insert("current_folder".into(), json!(fs_path));
                changed = true;
            }
        } else if cur.trim_end_matches('/') == fs_path {
            let next = builtin_location_folder(&guard, &state.app_data).map(|f| f.path).unwrap_or_default();
            if next != cur {
                guard.insert("current_folder".into(), json!(next));
                changed = true;
            }
        }
    } else if had_main {
        let main_paths: Vec<String> = folders
            .iter()
            .filter(|f| f.id == "main" || f.kind == "main")
            .map(|f| f.path.trim_end_matches('/').to_string())
            .collect();
        folders.retain(|f| f.id != "main" && f.kind != "main");
        guard.insert("folders".into(), serde_json::to_value(&folders).unwrap_or(Value::Null));
        changed = true;
        if cur.is_empty() || main_paths.iter().any(|p| p == cur.trim_end_matches('/')) {
            let next = builtin_location_folder(&guard, &state.app_data).map(|f| f.path).unwrap_or_default();
            guard.insert("current_folder".into(), json!(next));
        }
    }
    changed
}

fn main_storage_info(state: &AppState) -> MainStorageInfo {
    let access = file_access_ok();
    let m = state.settings.lock().unwrap();
    let uri = get_str(&m, "pref_main_tree", "");
    let fs_path = get_str(&m, "pref_main_fs", "");
    MainStorageInfo {
        direct: !uri.trim().is_empty() && !fs_path.trim().is_empty() && access,
        uri,
        name: get_str(&m, "pref_main_name", ""),
        path: get_str(&m, "pref_main_path", ""),
        fs: fs_path,
        auto: get_bool(&m, "pref_main_auto", true),
        access,
        picking: false,
        pick: None,
    }
}

/// Opens the Android folder picker for the main storage folder and reports the current choice.
/// The picker runs asynchronously; poll `get_main_storage` until `picking` is false.
#[tauri::command]
pub fn pick_main_storage_folder(state: State<'_, AppState>) -> Result<(), String> {
    if state.recorder.lock().unwrap().is_some() || state.saving.load(Ordering::SeqCst) {
        return Err("Stop recording before changing the main storage folder.".into());
    }
    #[cfg(target_os = "android")]
    {
        crate::android::pick_main_storage_folder()
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = state;
        Err("Choosing a main storage folder is only available in the Android build.".into())
    }
}

#[tauri::command]
pub fn get_main_storage(state: State<'_, AppState>) -> MainStorageInfo {
    let mut picking = false;
    let mut pick: Option<MainPickInfo> = None;
    let mut dirty = false;
    #[cfg(target_os = "android")]
    {
        let (still_picking, outcome) = crate::android::poll_main_pick();
        picking = still_picking;
        if let Some(o) = outcome {
            if o.ok && !o.uri.is_empty() {
                // Drop the permission of the previously chosen folder so grants do not pile up.
                let prev_tree = {
                    let guard = state.settings.lock().unwrap();
                    get_str(&guard, "pref_main_tree", "")
                };
                if !prev_tree.trim().is_empty() && prev_tree != o.uri {
                    crate::android::release_tree_permission(&prev_tree);
                }
                let fs_path = crate::android::tree_fs_path(&o.uri);
                let mut guard = state.settings.lock().unwrap();
                guard.insert("pref_main_tree".into(), json!(o.uri));
                guard.insert("pref_main_name".into(), json!(o.name));
                guard.insert("pref_main_path".into(), json!(o.path));
                guard.insert("pref_main_fs".into(), json!(fs_path));
                drop(guard);
                dirty = true;
                pick = Some(MainPickInfo { status: "chosen".into(), uri: o.uri, name: o.name, path: o.path, error: String::new() });
            } else if !o.error.is_empty() {
                pick = Some(MainPickInfo { status: "error".into(), uri: String::new(), name: String::new(), path: String::new(), error: o.error });
            } else {
                pick = Some(MainPickInfo { status: "cancelled".into(), uri: String::new(), name: String::new(), path: String::new(), error: String::new() });
            }
        }
    }
    // Also runs when the app regains focus after the "All files access" screen: once access is
    // granted the chosen folder becomes a library folder and (with auto on) the recording folder.
    if sync_main_storage(&state) {
        dirty = true;
    }
    if dirty {
        state.save_settings();
    }
    let mut info = main_storage_info(&state);
    info.picking = picking;
    info.pick = pick;
    info
}

/// Opens the Android "All files access" screen so a chosen shared folder can be written directly.
#[tauri::command]
pub fn open_all_files_access_settings() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        crate::android::open_all_files_access_settings()
    }
    #[cfg(not(target_os = "android"))]
    {
        Err("File access settings are only available in the Android build.".into())
    }
}

/// Forgets the chosen main storage folder and drops its persisted folder permission.
#[tauri::command]
pub fn clear_main_storage(state: State<'_, AppState>) -> MainStorageInfo {
    #[cfg(target_os = "android")]
    {
        let old = {
            let m = state.settings.lock().unwrap();
            get_str(&m, "pref_main_tree", "")
        };
        if !old.trim().is_empty() {
            crate::android::release_tree_permission(&old);
        }
    }
    {
        let mut guard = state.settings.lock().unwrap();
        guard.remove("pref_main_tree");
        guard.remove("pref_main_name");
        guard.remove("pref_main_path");
        guard.remove("pref_main_fs");
    }
    sync_main_storage(&state);
    state.save_settings();
    main_storage_info(&state)
}

#[derive(Debug, Serialize)]
pub struct MainStorageExport {
    pub uri: String,
    pub name: String,
    pub display_path: String,
}

/// Copies an existing library file into the chosen Android main storage folder.
/// With "All files access" the copy goes straight to the folder's filesystem path; otherwise it
/// falls back to the system folder picker (SAF) stream copy.
#[tauri::command(async)]
pub fn export_to_main_storage(state: State<'_, AppState>, path: String) -> Result<MainStorageExport, String> {
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("File not found.".into());
    }
    if state.recorder.lock().unwrap().is_some() || state.saving.load(Ordering::SeqCst) {
        return Err("Stop recording before copying files to main storage.".into());
    }
    let settings = state.settings.lock().unwrap().clone();
    let tree = get_str(&settings, "pref_main_tree", "");
    if tree.trim().is_empty() {
        return Err("Choose a main storage folder first in Settings > Storage.".into());
    }
    let disp = get_str(&settings, "pref_main_path", "");
    let fname = src.file_name().and_then(|s| s.to_str()).unwrap_or("recording").to_string();
    let display_of = |name: &str| -> String {
        if disp.is_empty() { name.to_string() } else { format!("{}/{}", disp.trim_end_matches('/'), name) }
    };
    // Direct mode: the shared folder is a normal directory for this app - copy without SAF.
    let fs_path = get_str(&settings, "pref_main_fs", "");
    if !fs_path.trim().is_empty() && file_access_ok() {
        let dir = PathBuf::from(fs_path.trim_end_matches('/'));
        if !dir.exists() {
            fs::create_dir_all(&dir).map_err(|e| format!("Could not open the main storage folder: {}", e))?;
        }
        if src.parent().map(|p| p == dir.as_path()).unwrap_or(false) {
            return Ok(MainStorageExport { uri: String::new(), name: fname.clone(), display_path: display_of(&fname) });
        }
        let src_len = fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
        let existing = dir.join(&fname);
        let dest = if existing.is_file() && fs::metadata(&existing).map(|m| m.len()).unwrap_or(u64::MAX) == src_len {
            existing // already there (same name and size): do not create a duplicate
        } else {
            let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("");
            let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("recording");
            let target = unique_path(&dir, stem, ext);
            fs::copy(&src, &target).map_err(|e| format!("Could not copy to main storage: {}", e))?;
            if fs::metadata(&target).map(|m| m.len()).unwrap_or(0) != src_len {
                let _ = fs::remove_file(&target);
                return Err("Could not copy to main storage: the copy could not be verified.".into());
            }
            target
        };
        let name = dest.file_name().and_then(|s| s.to_str()).unwrap_or(&fname).to_string();
        return Ok(MainStorageExport { uri: String::new(), name: name.clone(), display_path: display_of(&name) });
    }
    #[cfg(target_os = "android")]
    {
        let (uri, name) = crate::android::save_file_to_main_storage(&tree, &src.to_string_lossy(), &fname)?;
        let display_path = display_of(&name);
        Ok(MainStorageExport { uri, name, display_path })
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (fname, display_of);
        Err("Main storage folders are only available in the Android build.".into())
    }
}

#[derive(Debug, Serialize)]
pub struct ConsolidateResult {
    pub moved: usize,
    pub errors: Vec<String>,
}

#[tauri::command(async)]
pub fn consolidate_private_recordings(state: State<'_, AppState>) -> Result<ConsolidateResult, String> {
    let settings = state.settings.lock().unwrap().clone();
    let folders = folders_from_settings(&settings, &state.app_data);
    let src_folder = folders.iter().find(|f| f.kind == "internal").cloned();
    let kind = match get_i64(&settings, "pref_limit_to_sdcard_new", 3) {
        1 => "external",
        2 => "external",
        3 => "music",
        _ => "recordings",
    };
    let dst_folder = folders.iter().find(|f| f.kind == kind).cloned();
    let (Some(src), Some(dst)) = (src_folder, dst_folder) else {
        return Err("No target folder available.".into());
    };
    if src.path.eq_ignore_ascii_case(&dst.path) {
        return Ok(ConsolidateResult { moved: 0, errors: vec![] });
    }
    fs::create_dir_all(&dst.path).map_err(|e| format!("Cannot create destination: {}", e))?;
    let mut moved = 0usize;
    let mut errors = Vec::new();
    if let Ok(rd) = fs::read_dir(&src.path) {
        for ent in rd.flatten() {
            let p = ent.path();
            let md = match ent.metadata() { Ok(m) => m, Err(_) => continue };
            if !md.is_file() { continue; }
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
            if !is_media_ext(&ext) { continue; }
            let stem = p.file_stem().and_then(|e| e.to_str()).unwrap_or("recording");
            let target = unique_path(Path::new(&dst.path), stem, &ext);
            match copy_verify(&p, &target) {
                Ok(_) => match fs::remove_file(&p) {
                    Ok(_) => {
                        markers_after_copy(&state, &p.to_string_lossy(), &target.to_string_lossy(), true);
                        moved += 1;
                    }
                    Err(e) => errors.push(format!("Copied {}, but could not remove the private original: {}", p.file_name().unwrap_or_default().to_string_lossy(), e)),
                },
                Err(e) => errors.push(e),
            }
        }
    }
    Ok(ConsolidateResult { moved, errors })
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_status(state: State<'_, AppState>) -> Result<AppStatus, String> {
    let op = state.op.lock().unwrap().clone();
    let saving = state.saving.load(Ordering::SeqCst);
    let loading = state.loading.load(Ordering::SeqCst);
    let stretch_busy = state.stretch_busy.load(Ordering::SeqCst);
    let rec_meta = state.rec_meta.lock().unwrap().clone();
    let has_recorder = state.recorder.lock().unwrap().is_some();
    let settings = state.settings.lock().unwrap().clone();
    let mut pb = PlaybackStatus::from(state.playback.snapshot());
    pb.volume_pct = get_f64(&settings, "volumevalue", 100.0);
    let live = &state.live;
    let paused = has_recorder && live.paused.load(Ordering::Relaxed);
    let previewing = has_recorder && rec_meta.as_ref().map(|m| m.preview).unwrap_or(false);
    let mode = if let Some(o) = &op {
        o.kind.clone()
    } else if saving {
        "saving".into()
    } else if has_recorder {
        if previewing {
            if paused { "preview_paused".into() } else { "preview".into() }
        } else if paused {
            "paused".into()
        } else {
            "recording".into()
        }
    } else if pb.playing {
        "playing".into()
    } else if loading {
        "loading".into()
    } else {
        "idle".into()
    };
    let live_peaks = if has_recorder || saving { live.peaks.lock().unwrap().clone() } else { Vec::new() };
    let input_device = {
        // Only trust the live handle's device while a take is actually running; afterwards
        // the next take follows the saved preference (input_hint), which can be switched.
        let d = if has_recorder { live.input_device.lock().unwrap().clone() } else { String::new() };
        if d.is_empty() { state.input_hint.lock().unwrap().clone() } else { d }
    };
    let output_device = {
        let d = state.playback.output_device.lock().unwrap().clone();
        if d.is_empty() { state.output_hint.lock().unwrap().clone() } else { d }
    };
    let cpu = win::cpu_percent(&mut state.cpu.lock().unwrap());
    let backing = state.backing_track.lock().unwrap().clone();
    Ok(AppStatus {
        mode,
        recording: has_recorder && !previewing,
        previewing,
        paused,
        saving,
        loading,
        stretch_busy,
        elapsed_ms: live.elapsed_ms.load(Ordering::Relaxed),
        live_peaks,
        peak_db: live.peak_db(),
        rms_db: live.rms_db(),
        playback: pb,
        operation: op,
        backing_track: backing,
        input_device,
        output_device,
        cpu,
        recovered: state.recovered.lock().unwrap().clone(),
        time_limit_ms: get_i64(&settings, "recordingtimelimitvalue", 0) as u64,
        ffmpeg_ok: state.ffmpeg.is_file() || which_ok(&state.ffmpeg),
    })
}

// ---------------------------------------------------------------------------
// Incremental live recording frames + overwrite (rewind while paused)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct LiveFrame {
    pub active: bool,
    pub paused: bool,
    pub elapsed_ms: u64,
    pub total: usize,
    pub gen: u64,
    pub reset: bool,
    pub peaks: Vec<f32>,
}

/// Lightweight polling endpoint for the live waveform: returns only the peaks added since
/// `from` (or the whole list when the generation changed / the list was truncated or merged).
#[tauri::command]
pub fn get_live_frame(state: State<'_, AppState>, from: usize, gen: u64) -> LiveFrame {
    let (has, paused) = {
        let guard = state.recorder.lock().unwrap();
        match guard.as_ref() {
            Some(h) => (true, h.pause_flag.load(Ordering::SeqCst)),
            None => (false, false),
        }
    };
    if !has {
        return LiveFrame { active: false, paused: false, elapsed_ms: 0, total: 0, gen: 0, reset: true, peaks: Vec::new() };
    }
    let elapsed_ms = state.live.elapsed_ms.load(Ordering::Relaxed);
    let peaks = state.live.peaks.lock().unwrap();
    let total = peaks.len();
    let cur_gen = state.live.peaks_gen.load(Ordering::SeqCst);
    let reset = gen != cur_gen || from > total;
    let slice: Vec<f32> = if reset {
        peaks.clone()
    } else {
        peaks[from.min(total)..].to_vec()
    };
    LiveFrame { active: true, paused, elapsed_ms, total, gen: cur_gen, reset, peaks: slice }
}

#[derive(Debug, Serialize)]
pub struct OverwriteResult {
    pub elapsed_ms: u64,
    pub frames: u64,
}

/// Truncates the paused recording at `position_ms`; resuming then overwrites the old tail.
#[tauri::command(async)]
pub fn overwrite_recording(state: State<'_, AppState>, position_ms: u64) -> Result<OverwriteResult, String> {
    let guard = state.recorder.lock().unwrap();
    let Some(handle) = guard.as_ref() else {
        return Err("No recording in progress.".into());
    };
    let (frames, elapsed_ms) = handle.overwrite(position_ms)?;
    Ok(OverwriteResult { elapsed_ms, frames })
}

// ---------------------------------------------------------------------------
// Playback + stretch
// ---------------------------------------------------------------------------

fn compute_stretched_pcm(ffmpeg: &Path, cache: &Path, src: &str, stretch: &StretchParams) -> Result<(Arc<Vec<f32>>, u64), String> {
    let work = cache.join("work");
    fs::create_dir_all(&work).ok();
    let tmp = work.join(format!("stretch_{}.wav", stamp_nanos()));
    let filter = stretch_filter(ffmpeg, src, stretch);
    let args: Vec<String> = vec![
        "-i".into(),
        src.to_string(),
        "-vn".into(),
        "-af".into(),
        filter,
        "-ar".into(),
        PLAY_RATE.to_string(),
        "-ac".into(),
        "2".into(),
        "-c:a".into(),
        "pcm_s16le".into(),
        tmp.to_string_lossy().to_string(),
    ];
    let run = run_simple(ffmpeg, &args);
    if let Err(e) = run {
        let _ = fs::remove_file(&tmp);
        return Err(format!("Time-stretching failed: {}", e));
    }
    let res = decode_pcm(ffmpeg, &tmp, PLAY_RATE);
    let _ = fs::remove_file(&tmp);
    let pcm = res?;
    let frames = pcm.len() / 2;
    let dur = frames as u64 * 1000 / PLAY_RATE as u64;
    if frames == 0 {
        return Err("Time-stretching produced no audio.".into());
    }
    Ok((pcm, dur))
}

#[tauri::command(async)]
pub fn open_file(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File not found.".into());
    }
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before playing a file.".into());
    }
    let gen = state.load_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let _guard = BoolFlagGuard::new(&state.loading);
    let settings = state.settings.lock().unwrap().clone();
    let pcm = decode_pcm(&state.ffmpeg, &p, PLAY_RATE)?;
    let frames = pcm.len() / 2;
    let duration_ms = frames as u64 * 1000 / PLAY_RATE as u64;
    if frames == 0 || duration_ms == 0 {
        return Err("File contains no readable audio.".into());
    }
    if state.load_gen.load(Ordering::SeqCst) != gen {
        return Ok(());
    }
    let volume = (get_f64(&settings, "volumevalue", 100.0) / 100.0) as f32;
    state.playback.load(pcm, &path, duration_ms, volume);
    let stretch = settings_stretch(&settings);
    if !stretch.is_neutral() {
        let res = compute_stretched_pcm(&state.ffmpeg, &state.cache_dir, &path, &stretch);
        if state.load_gen.load(Ordering::SeqCst) != gen {
            return Ok(());
        }
        match res {
            Ok((pcm, timeline)) => state.playback.set_stretched(Some(pcm), timeline),
            Err(e) => {
                // Keep the original audio playable; surface the stretch error.
                state.playback.set_stretched(None, 0);
                return Err(e);
            }
        }
    } else {
        state.playback.set_stretched(None, 0);
    }
    let loop_sel = get_bool(&settings, "loopvalue", false);
    let invert = get_bool(&settings, "invertvalue", false);
    state.playback.set_loop(loop_sel, invert);
    state.playback.set_selection_ms(0, duration_ms);
    Ok(())
}

#[tauri::command(async)]
pub fn set_stretch(state: State<'_, AppState>, tempo: f32, pitch: f32, rate: f32, speech: bool) -> Result<(), String> {
    let stretch = StretchParams { tempo, pitch, rate, speech };
    {
        let mut guard = state.settings.lock().unwrap();
        guard.insert("tempovalue".into(), json!(tempo));
        guard.insert("pitchvalue".into(), json!(pitch));
        guard.insert("ratevalue".into(), json!(rate));
        guard.insert("speechvalue".into(), json!(speech));
        drop(guard);
        state.save_settings();
    }
    let gen = state.stretch_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let snap = state.playback.snapshot();
    if !snap.loaded || snap.path.is_none() {
        return Ok(());
    }
    let path = snap.path.clone().unwrap();
    let _guard = BoolFlagGuard::new(&state.stretch_busy);
    if stretch.is_neutral() {
        if state.stretch_gen.load(Ordering::SeqCst) == gen {
            state.playback.set_stretched(None, 0);
        }
        return Ok(());
    }
    let res = compute_stretched_pcm(&state.ffmpeg, &state.cache_dir, &path, &stretch);
    if state.stretch_gen.load(Ordering::SeqCst) != gen {
        return Ok(());
    }
    match res {
        Ok((pcm, timeline)) => {
            state.playback.set_stretched(Some(pcm), timeline);
            Ok(())
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub fn close_file(state: State<'_, AppState>) -> Result<(), String> {
    state.load_gen.fetch_add(1, Ordering::SeqCst);
    state.playback.unload();
    Ok(())
}

#[tauri::command]
pub fn play_playback(state: State<'_, AppState>) -> Result<(), String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("Recording in progress.".into());
    }
    state.load_gen.fetch_add(1, Ordering::SeqCst);
    state.playback.play()
}

#[tauri::command]
pub fn pause_playback(state: State<'_, AppState>) -> Result<(), String> {
    state.playback.pause();
    Ok(())
}

#[tauri::command]
pub fn stop_playback(state: State<'_, AppState>) -> Result<(), String> {
    state.playback.stop();
    Ok(())
}

#[tauri::command]
pub fn seek_playback(state: State<'_, AppState>, position_ms: u64) -> Result<(), String> {
    state.playback.seek_source_ms(position_ms);
    Ok(())
}

#[tauri::command]
pub fn set_playback_selection(state: State<'_, AppState>, start_ms: u64, end_ms: u64) -> Result<(), String> {
    state.playback.set_selection_ms(start_ms, end_ms);
    Ok(())
}

#[tauri::command]
pub fn set_playback_loop(state: State<'_, AppState>, loop_sel: bool, invert: bool) -> Result<(), String> {
    state.playback.set_loop(loop_sel, invert);
    let mut guard = state.settings.lock().unwrap();
    guard.insert("loopvalue".into(), json!(loop_sel));
    guard.insert("invertvalue".into(), json!(invert));
    drop(guard);
    state.save_settings();
    Ok(())
}

#[tauri::command]
pub fn set_volume(state: State<'_, AppState>, value: f64) -> Result<(), String> {
    let v = value.clamp(0.0, 100.0);
    state.playback.set_volume((v / 100.0) as f32);
    {
        let mut guard = state.settings.lock().unwrap();
        guard.insert("volumevalue".into(), json!(v));
    }
    state.save_settings();
    Ok(())
}

#[tauri::command]
pub fn set_backing_track(state: State<'_, AppState>, path: Option<String>) -> Result<(), String> {
    let mut guard = state.backing_track.lock().unwrap();
    match &path {
        Some(p) if !Path::new(p).is_file() => return Err("Backing track file not found.".into()),
        _ => {}
    }
    *guard = path.clone();
    drop(guard);
    {
        let mut s = state.settings.lock().unwrap();
        s.insert("backing_track".into(), json!(path.clone().unwrap_or_default()));
    }
    state.save_settings();
    Ok(())
}

#[tauri::command(async)]
pub fn get_backing_pcm(state: State<'_, AppState>, path: String) -> Result<u64, String> {
    // Used only for validation / previewing duration in the backing track dialog.
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File not found.".into());
    }
    Ok(probe_duration_ms(&state.ffmpeg, &p))
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct StartResult {
    pub target: Option<String>,
    pub preview: bool,
    pub warning: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct StopResult {
    pub file: Option<String>,
    pub duration_ms: u64,
    pub warning: Option<String>,
    /// Android main storage copy (display path) when the take was copied into the chosen shared folder.
    pub main_storage_file: Option<String>,
}

fn stop_backing_playback(state: &AppState) {
    if state.playback.snapshot().backing {
        state.playback.stop();
        state.playback.unload();
    }
}

#[tauri::command(async)]
pub fn start_recording(state: State<'_, AppState>, preview: bool) -> Result<StartResult, String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("A recording is already in progress.".into());
    }
    if state.saving.load(Ordering::SeqCst) {
        return Err("The previous recording is still being saved.".into());
    }
    if state.op.lock().unwrap().is_some() {
        return Err("Wait for the current operation to finish.".into());
    }
    #[cfg(target_os = "android")]
    if !crate::android::has_record_permission() {
        crate::android::request_record_permission();
        return Err("Microphone permission is required. Tap Allow on the permission dialog (or enable Microphone for Recorder Pro in system settings), then press record again.".into());
    }
    let settings = state.settings.lock().unwrap().clone();
    let format = get_i64(&settings, "pref_format", 2) as i32;
    let codec = if preview { 1 } else { format };
    // 1..=7 are WAV, MP3, OGG, WMA, FLAC, OPUS, M4A. Legacy/unknown values fall back to MP3.
    let codec = if (1..=7).contains(&codec) { codec } else { 2 };
    let frequency = get_i64(&settings, "pref_frequency", 44100).clamp(8000, 96000) as u32;
    let config = get_i64(&settings, "pref_conf", 1).clamp(0, 2) as i32;
    let bitrate = get_i64(&settings, "pref_bitrate", 128) as u32;
    let quality = get_i64(&settings, "pref_quality", 7) as u32;
    let gain_db = get_f64(&settings, "gainvalue", 0.0) as f32;
    let agc = get_bool(&settings, "pref_agc", false) || get_bool(&settings, "effectsagc", false);
    let ns = get_bool(&settings, "effectsns", false);
    let aec = get_bool(&settings, "effectsaec", false);
    let skip = get_bool(&settings, "skipsilencevalue", false);
    let skip_threshold = get_f64(&settings, "skipsilencethresholdvalue", -15.0) as f32;
    let skip_before = (get_i64(&settings, "skipsilencebeforevalue", 2).max(0) * 1000) as u64;
    let skip_after = (get_i64(&settings, "skipsilenceaftervalue", 2).max(0) * 1000) as u64;

    let ext = if preview { "wav" } else { codec_ext(codec) };
    let folder = state.current_folder_path();
    let now = chrono::Local::now();
    let name_index = get_i64(&settings, "pref_recording_name_format", 0) as i32;
    let stem = if preview { format!("preview_{}", now.format("%Y%m%d_%H%M%S")) } else { name_for_now(name_index, now) };
    let target = if preview {
        None
    } else {
        if !folder.is_dir() {
            return Err("The recording could not be saved: the destination folder is not writable. Check it in Settings.".into());
        }
        // Probe writability before recording so the user knows immediately.
        let probe = folder.join(format!(".recpro_write_test_{}", stamp_nanos()));
        match fs::write(&probe, b"ok") {
            Ok(_) => {
                let _ = fs::remove_file(&probe);
            }
            Err(_) => return Err("The recording could not be saved: the destination folder is not writable. Check it in Settings.".into()),
        }
        Some(unique_path(&folder, &stem, ext))
    };
    let temp_wav = state.cache_dir.join(format!("rec_{}_{}.wav", std::process::id(), stamp_nanos()));
    let cfg = RecordConfig {
        temp_wav: temp_wav.clone(),
        requested_rate: frequency,
        requested_config: config,
        gain_db,
        agc,
        ns,
        aec,
        skip_silence: skip,
        skip_threshold_db: skip_threshold,
        skip_before_ms: skip_before,
        skip_after_ms: skip_after,
    };

    // Prepare optional backing track before starting the recorder.
    let mut backing_warning: Option<String> = None;
    let backing_path = if preview { None } else { state.backing_track.lock().unwrap().clone() };
    let mut backing_pcm: Option<(Arc<Vec<f32>>, String, u64)> = None;
    if let Some(bt) = backing_path {
        let volume = (get_f64(&settings, "volumevalue", 100.0) / 100.0) as f32;
        let _ = volume;
        let stretch = settings_stretch(&settings);
        let res = if stretch.is_neutral() {
            decode_pcm(&state.ffmpeg, Path::new(&bt), PLAY_RATE).map(|pcm| {
                let frames = pcm.len() / 2;
                (pcm, frames as u64 * 1000 / PLAY_RATE as u64)
            })
        } else {
            compute_stretched_pcm(&state.ffmpeg, &state.cache_dir, &bt, &stretch)
        };
        match res {
            Ok((pcm, dur)) => backing_pcm = Some((pcm, bt, dur)),
            Err(e) => backing_warning = Some(format!("Backing track could not be loaded: {}", e)),
        }
    }

    let live = state.live.clone();
    let preferred_input = get_str(&settings, "pref_input_device", "");
    let handle = RecordingHandle::start(cfg, live, if preferred_input.trim().is_empty() { None } else { Some(preferred_input) })?;
    let input_device = handle.input_device.clone();
    *state.rec_meta.lock().unwrap() = Some(RecMeta {
        preview,
        target: target.clone(),
        stem: stem.clone(),
        codec,
        frequency,
        config,
        bitrate,
        quality,
        backing_used: backing_pcm.is_some(),
    });
    *state.recorder.lock().unwrap() = Some(handle);
    if get_bool(&settings, "pref_fullwakelock", false) {
        win::keep_awake(true);
    }
    if let Some((pcm, bt, dur)) = backing_pcm {
        let volume = (get_f64(&settings, "volumevalue", 100.0) / 100.0) as f32;
        state.playback.load_backing(pcm, &bt, dur, volume);
        state.playback.set_loop(true, false);
        if let Err(e) = state.playback.play() {
            stop_backing_playback(&state);
            backing_warning = Some(format!("Backing track could not play: {}", e));
        }
    } else {
        state.playback.stop();
    }
    *state.input_hint.lock().unwrap() = input_device;
    Ok(StartResult { target: target.map(|p| p.to_string_lossy().to_string()), preview, warning: backing_warning })
}

#[tauri::command]
pub fn toggle_pause_recording(state: State<'_, AppState>) -> Result<bool, String> {
    let guard = state.recorder.lock().unwrap();
    let Some(handle) = guard.as_ref() else {
        return Err("Not recording.".into());
    };
    let next = !handle.pause_flag.load(Ordering::SeqCst);
    handle.set_paused(next);
    Ok(next)
}

#[tauri::command(async)]
pub fn stop_recording(state: State<'_, AppState>) -> Result<StopResult, String> {
    let handle_opt = state.recorder.lock().unwrap().take();
    let Some(mut handle) = handle_opt else {
        return Ok(StopResult { file: None, duration_ms: 0, warning: None, main_storage_file: None });
    };
    state.saving.store(true, Ordering::SeqCst);
    let meta = state.rec_meta.lock().unwrap().take();
    let stopped = handle.stop();
    stop_backing_playback(&state);
    win::keep_awake(false);
    // A microphone may have been chosen while this take was running; once idle, re-point
    // the status hint at the saved preference for the next take.
    let _ = scan_input_devices(&state);
    let temp = handle.cfg.temp_wav.clone();
    let meta = match meta {
        Some(m) => m,
        None => {
            state.saving.store(false, Ordering::SeqCst);
            state.live.reset();
            return Err("Recording state was lost.".into());
        }
    };
    if meta.preview {
        // Preview is never kept: discard the temporary file.
        let _ = fs::remove_file(&temp);
        state.saving.store(false, Ordering::SeqCst);
        state.live.reset();
        return Ok(StopResult { file: None, duration_ms: 0, warning: None, main_storage_file: None });
    }
    let settings = state.settings.lock().unwrap().clone();
    let result = match stopped {
        Ok(recorded) => finalize_recording(&state.ffmpeg, &state.cache_dir, &settings, &recorded, &meta),
        Err(e) => {
            let _ = fs::remove_file(&temp);
            Err(e)
        }
    };
    match result {
        Ok((path, mut warning)) => {
            let duration_ms = probe_duration_ms(&state.ffmpeg, &path);
            // Android main storage: with "All files access" the chosen shared folder is a normal
            // library folder, so the take was written straight into it - nothing to copy.
            // Otherwise (older Android or non-local providers) the finished file is copied into
            // the chosen folder when the direct/auto option is on.
            let mut main_storage_file: Option<String> = None;
            #[cfg(target_os = "android")]
            {
                let tree = get_str(&settings, "pref_main_tree", "");
                let auto = get_bool(&settings, "pref_main_auto", true);
                let fs_path = get_str(&settings, "pref_main_fs", "").trim_end_matches('/').to_string();
                let disp = get_str(&settings, "pref_main_path", "");
                let display_of = |name: &str| if disp.is_empty() { name.to_string() } else { format!("{}/{}", disp.trim_end_matches('/'), name) };
                let in_main = !fs_path.is_empty()
                    && path.parent().map(|p| p.to_string_lossy().trim_end_matches('/') == fs_path).unwrap_or(false);
                if in_main && !tree.trim().is_empty() {
                    let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or("recording");
                    main_storage_file = Some(display_of(fname));
                } else if !tree.trim().is_empty() && auto {
                    let fname = path.file_name().and_then(|s| s.to_str()).unwrap_or("recording").to_string();
                    match crate::android::save_file_to_main_storage(&tree, &path.to_string_lossy(), &fname) {
                        Ok((_uri, final_name)) => {
                            main_storage_file = Some(display_of(&final_name));
                        }
                        Err(e) => {
                            let msg = format!("Recording saved in the app library, but it could not be copied to main storage: {}", e);
                            warning = Some(match warning { Some(w) => format!("{} {}", w, msg), None => msg });
                        }
                    }
                }
            }
            state.saving.store(false, Ordering::SeqCst);
            state.live.reset();
            Ok(StopResult { file: Some(path.to_string_lossy().to_string()), duration_ms, warning, main_storage_file })
        }
        Err(e) => {
            state.saving.store(false, Ordering::SeqCst);
            state.live.reset();
            Err(e)
        }
    }
}

#[tauri::command(async)]
pub fn split_recording(state: State<'_, AppState>) -> Result<StopResult, String> {
    if state.recorder.lock().unwrap().is_none() {
        return Err("Not recording.".into());
    }
    let preview = state.rec_meta.lock().unwrap().as_ref().map(|m| m.preview).unwrap_or(false);
    if preview {
        return Err("Split is only available while recording.".into());
    }
    let stopped = stop_recording(state.clone())?;
    let started = start_recording(state, false);
    match started {
        Ok(r) => Ok(StopResult { file: stopped.file, duration_ms: stopped.duration_ms, warning: r.warning.or(stopped.warning), main_storage_file: stopped.main_storage_file }),
        Err(e) => Err(format!("Previous part was saved{}, but the next recording could not start: {}", stopped.file.map(|f| format!(" as {}", Path::new(&f).file_name().unwrap_or_default().to_string_lossy())).unwrap_or_default(), e)),
    }
}

// ---------------------------------------------------------------------------
// Metadata, pickers, markers
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct MetadataInfo {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub comment: String,
    pub cover_data_url: Option<String>,
    pub file_name: String,
    pub duration_ms: u64,
    pub size: u64,
}

#[tauri::command(async)]
pub fn read_metadata(state: State<'_, AppState>, path: String) -> Result<MetadataInfo, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File not found.".into());
    }
    let settings = state.settings.lock().unwrap().clone();
    let tags = tags_with_defaults(&state.ffmpeg, &p);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
    let cover = extract_cover_data_url(&state.ffmpeg, &p, &state.cache_dir.join("work"));
    Ok(MetadataInfo {
        title: tags.title.unwrap_or(stem),
        artist: tags.artist.unwrap_or_else(|| get_str(&settings, "pref_metadata_artist", "Recorder Pro")),
        album: tags.album.unwrap_or_else(|| get_str(&settings, "pref_metadata_album", "Recorded with Recorder Pro")),
        comment: tags.comment.unwrap_or_else(|| get_str(&settings, "pref_metadata_comment", "")),
        cover_data_url: cover,
        file_name: p.file_name().and_then(|s| s.to_str()).unwrap_or("").to_string(),
        duration_ms: probe_duration_ms(&state.ffmpeg, &p),
        size: fs::metadata(&p).map(|m| m.len()).unwrap_or(0),
    })
}

#[derive(Debug, Deserialize)]
pub struct MetadataSave {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub comment: String,
    #[serde(default)]
    pub cover_mode: String,
    #[serde(default)]
    pub cover_path: Option<String>,
}

#[tauri::command(async)]
pub fn save_metadata(state: State<'_, AppState>, path: String, data: MetadataSave) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File not found.".into());
    }
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before editing metadata.".into());
    }
    let tags = TagValues { title: Some(data.title), artist: Some(data.artist), album: Some(data.album), comment: Some(data.comment) };
    let cover = data.cover_path.as_ref().map(PathBuf::from);
    save_file_metadata(&state.ffmpeg, &state.cache_dir, &p, &tags, &data.cover_mode, cover.as_deref())
}

#[derive(Debug, Serialize)]
pub struct PickedAudio {
    pub path: String,
    pub name: String,
    pub duration_ms: u64,
}

#[tauri::command(async)]
pub fn pick_audio_file(state: State<'_, AppState>) -> Result<Option<PickedAudio>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = state;
        return Err("Choosing external audio files is not available in the Android build. Select a recording from the library instead.".into());
    }
    #[cfg(not(target_os = "android"))]
    let picked = rfd::FileDialog::new()
        .set_title("Choose an audio file")
        .add_filter("Audio and video", &["wav", "mp3", "ogg", "wma", "flac", "opus", "m4a", "spx", "aac", "mka", "mp4", "mkv", "mov", "avi", "webm", "wmv", "m4v"])
        .add_filter("All files", &["*"])
        .pick_file();
    #[cfg(target_os = "android")]
    let picked: Option<PathBuf> = None;
    let Some(p) = picked else { return Ok(None) };
    let duration_ms = probe_duration_ms(&state.ffmpeg, &p);
    if duration_ms == 0 {
        return Err("File format not supported or file contains no audio.".into());
    }
    Ok(Some(PickedAudio { name: p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string(), path: p.to_string_lossy().to_string(), duration_ms }))
}

#[derive(Debug, Serialize)]
pub struct PickedImage {
    pub path: String,
    pub data_url: String,
}

#[tauri::command(async)]
pub fn pick_image_file() -> Result<Option<PickedImage>, String> {
    #[cfg(target_os = "android")]
    {
        return Err("Choosing cover art from device storage is not available in the Android build.".into());
    }
    #[cfg(not(target_os = "android"))]
    let picked = rfd::FileDialog::new()
        .set_title("Choose cover art")
        .add_filter("Images", &["jpg", "jpeg", "png", "webp", "bmp", "gif"])
        .pick_file();
    #[cfg(target_os = "android")]
    let picked: Option<PathBuf> = None;
    let Some(p) = picked else { return Ok(None) };
    let data_url = image_to_data_url(&p)?;
    Ok(Some(PickedImage { path: p.to_string_lossy().to_string(), data_url }))
}

#[tauri::command]
pub fn get_markers(state: State<'_, AppState>, path: String) -> Result<Vec<Marker>, String> {
    Ok(load_marker_map(&state).get(&marker_key(&path)).cloned().unwrap_or_default())
}

#[tauri::command]
pub fn save_markers(state: State<'_, AppState>, path: String, markers: Vec<Marker>) -> Result<(), String> {
    let mut map = load_marker_map(&state);
    let key = marker_key(&path);
    let mut clean: Vec<Marker> = markers.into_iter().filter(|m| m.time_ms <= 1000 * 60 * 60 * 24 * 30).collect();
    clean.sort_by_key(|m| m.time_ms);
    if clean.is_empty() {
        map.remove(&key);
    } else {
        map.insert(key, clean);
    }
    save_marker_map(&state, &map);
    Ok(())
}

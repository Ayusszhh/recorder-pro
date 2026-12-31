use chrono::{DateTime, Local};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub type SettingsMap = Map<String, Value>;

pub const BITRATES: [u32; 15] = [24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
pub const SAMPLE_RATES: [u32; 9] = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
pub const CODEC_EXT: [&str; 8] = ["wav", "mp3", "ogg", "wma", "flac", "opus", "m4a", "spx"];
pub const CODEC_LABEL: [&str; 8] = ["WAV", "MP3", "OGG Vorbis", "WMA", "FLAC", "OPUS", "M4A (AAC)", "Speex"];
pub const AUDIO_EXT: [&str; 12] = ["wav", "mp3", "ogg", "wma", "flac", "opus", "m4a", "spx", "aac", "mka", "mp4", "webm"];
pub const VIDEO_EXT: [&str; 12] = ["mp4", "m4v", "mka", "mkv", "avi", "mov", "asf", "ogv", "wmv", "flv", "f4v", "webm"];
pub const NAME_FORMATS: [&str; 6] = [
    "%Y%m%d_%H%M%S",
    "%Y-%m-%d %H.%M.%S",
    "%Y-%m-%d %Hh%Mm%Ss",
    "%d%m%Y_%I%M%S_%p",
    "%d-%m-%Y %I.%M.%S %p",
    "%d-%m-%Y %Ih%Mm%Ss %p",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub path: String,
    pub kind: String,
    pub removable: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileEntry {
    pub name: String,
    pub stem: String,
    pub path: String,
    pub size: u64,
    pub modified_ms: i64,
    pub ext: String,
    pub duration_ms: u64,
    pub is_video: bool,
}

#[derive(Debug, Clone, Default)]
pub struct StretchParams {
    pub tempo: f32,
    pub pitch: f32,
    pub rate: f32,
    pub speech: bool,
}

impl StretchParams {
    pub fn is_neutral(&self) -> bool {
        self.tempo.abs() < 0.01 && self.pitch.abs() < 0.01 && self.rate.abs() < 0.01
    }

    /// SoundTouch-like relation between tempo, pitch and rate.
    /// Returns (tempo ratio, pitch ratio, duration factor).
    pub fn ratios(&self) -> (f64, f64, f64) {
        let rate = 1.0 + self.rate as f64 / 100.0;
        let tempo = (1.0 + self.tempo as f64 / 100.0) * rate;
        let pitch = 2.0_f64.powf(self.pitch as f64 / 12.0) * rate;
        let tempo = tempo.clamp(0.02, 50.0);
        let pitch = pitch.clamp(0.1, 10.0);
        (tempo, pitch, 1.0 / tempo)
    }
}

pub fn default_settings() -> SettingsMap {
    let mut m = SettingsMap::new();
    let mut put = |k: &str, v: Value| {
        m.insert(k.to_string(), v);
    };
    put("pref_source", json!(1));
    put("pref_input_device", json!(""));
    put("pref_frequency", json!(44100));
    put("pref_conf", json!(1));
    put("pref_format", json!(2));
    put("pref_encoding", json!(1));
    put("pref_bitrate", json!(128));
    put("pref_quality", json!(7));
    put("pref_agc", json!(false));
    put("pref_fullwakelock", json!(false));
    put("pref_auto_convert", json!(false));
    put("pref_convert_delete", json!(false));
    put("pref_convert_codec", json!(2));
    put("pref_convert_frequence", json!(44100));
    put("pref_convert_configuration", json!(1));
    put("pref_convert_bitrate", json!(128));
    put("pref_convert_quality", json!(7));
    put("pref_convert_tool_codec", json!(2));
    put("pref_convert_tool_frequence", json!(44100));
    put("pref_convert_tool_configuration", json!(1));
    put("pref_convert_tool_bitrate", json!(128));
    put("pref_convert_tool_quality", json!(7));
    put("pref_convert_tool_delete", json!(false));
    put("pref_edit_tool_codec", json!(0));
    put("pref_edit_tool_frequence", json!(44100));
    put("pref_edit_tool_config", json!(1));
    put("pref_edit_tool_bitrate", json!(128));
    put("pref_edit_tool_quality", json!(7));
    put("pref_edit_tool_delete", json!(false));
    put("pref_show_wav", json!(true));
    put("pref_preview", json!(false));
    put("pref_vibrate", json!(true));
    put("pref_notif", json!(true));
    put("pref_metadata", json!(true));
    put("pref_metadata_artist", json!("Recorder Pro"));
    put("pref_metadata_album", json!("Recorded with Recorder Pro"));
    put("pref_metadata_comment", json!("Recorded with Recorder Pro."));
    put("pref_metadata_cover", json!(""));
    put("pref_limit_to_sdcard_new", json!(3));
    put("pref_main_tree", json!(""));
    put("pref_main_name", json!(""));
    put("pref_main_path", json!(""));
    put("pref_main_fs", json!(""));
    put("pref_main_auto", json!(true));
    put("pref_recording_name_format", json!(0));
    put("pref_language", json!(1));
    put("pref_theme", json!(1));
    put("pref_media_button", json!(3));
    put("pref_move_private_recordings", json!(false));
    put("pref_force_hardware_frequency_compat", json!(true));
    put("pref_sort", json!("date_desc"));
    // Option panels / runtime preferences (same keys as the original app).
    put("gainvalue", json!(0.0));
    put("volumevalue", json!(100.0));
    put("loopvalue", json!(false));
    put("invertvalue", json!(false));
    put("tempovalue", json!(0.0));
    put("pitchvalue", json!(0.0));
    put("ratevalue", json!(0.0));
    put("speechvalue", json!(false));
    put("recordingtimelimitvalue", json!(0u64));
    put("skipsilencevalue", json!(false));
    put("skipsilencebeforevalue", json!(2));
    put("skipsilenceaftervalue", json!(2));
    put("skipsilencethresholdvalue", json!(-15.0));
    put("audiooutvalue", json!(false));
    put("effectsns", json!(false));
    put("effectsaec", json!(false));
    put("effectsagc", json!(false));
    put("pref_option_recording_expanded", json!(true));
    put("pref_option_playing_expanded", json!(true));
    put("folders", json!([]));
    put("current_folder", json!(""));
    m
}

pub fn get_bool(m: &SettingsMap, k: &str, default: bool) -> bool {
    m.get(k).and_then(|v| v.as_bool()).unwrap_or(default)
}
pub fn get_i64(m: &SettingsMap, k: &str, default: i64) -> i64 {
    m.get(k)
        .and_then(|v| {
            v.as_i64()
                .or_else(|| v.as_f64().map(|f| f as i64))
                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        })
        .unwrap_or(default)
}
pub fn get_f64(m: &SettingsMap, k: &str, default: f64) -> f64 {
    m.get(k)
        .and_then(|v| {
            v.as_f64()
                .or_else(|| v.as_i64().map(|i| i as f64))
                .or_else(|| v.as_str().and_then(|s| s.parse().ok()))
        })
        .unwrap_or(default)
}
pub fn get_str(m: &SettingsMap, k: &str, default: &str) -> String {
    m.get(k).and_then(|v| v.as_str()).unwrap_or(default).to_string()
}

pub fn codec_ext(codec: i32) -> &'static str {
    CODEC_EXT[(codec.clamp(1, 8) - 1) as usize]
}
pub fn ext_codec(ext: &str) -> Option<i32> {
    CODEC_EXT
        .iter()
        .position(|e| e.eq_ignore_ascii_case(ext))
        .map(|i| i as i32 + 1)
}
pub fn codec_label(codec: i32) -> &'static str {
    CODEC_LABEL[(codec.clamp(1, 8) - 1) as usize]
}

pub fn name_for_now(index: i32, now: DateTime<Local>) -> String {
    let fmt = NAME_FORMATS[index.clamp(0, 5) as usize];
    now.format(fmt).to_string()
}

pub fn sanitize_name(input: &str) -> String {
    let mut s: String = input
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if (c as u32) < 32 => '_',
            _ => c,
        })
        .collect();
    s = s.trim_end_matches([' ', '.']).trim().to_string();
    if s.is_empty() {
        s = "untitled".into();
    }
    let upper = s.to_uppercase();
    let base = upper.split('.').next().unwrap_or("").to_string();
    let reserved = ["CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"];
    if reserved.contains(&base.as_str()) {
        s = format!("_{}", s);
    }
    s
}

/// Ensure that `name` ends with `.ext`, keeping an explicit extension only if it
/// already matches the requested codec.
pub fn normalize_output_stem(name: &str, ext: &str) -> String {
    let clean = sanitize_name(name);
    let lower = clean.to_lowercase();
    let suffix = format!(".{}", ext.to_lowercase());
    if lower.ends_with(&suffix) {
        clean[..clean.len() - suffix.len()].to_string()
    } else if let Some(pos) = clean.rfind('.') {
        let candidate = clean[pos + 1..].to_lowercase();
        if AUDIO_EXT.contains(&candidate.as_str()) || VIDEO_EXT.contains(&candidate.as_str()) {
            clean[..pos].to_string()
        } else {
            clean
        }
    } else {
        clean
    }
}

pub fn unique_path(dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let ext = ext.trim_start_matches('.');
    let mut candidate = dir.join(format!("{}.{}", stem, ext));
    if !candidate.exists() {
        return candidate;
    }
    for i in 1..100000 {
        candidate = dir.join(format!("{}-{}.{}", stem, i, ext));
        if !candidate.exists() {
            return candidate;
        }
    }
    let stamp = Local::now().format("%Y%m%d_%H%M%S%3f");
    dir.join(format!("{}_{}.{}", stem, stamp, ext))
}

pub fn home_dir() -> PathBuf {
    if let Ok(p) = std::env::var("USERPROFILE") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    if let Ok(p) = std::env::var("HOME") {
        if !p.is_empty() {
            return PathBuf::from(p);
        }
    }
    PathBuf::from(".")
}

pub fn build_default_folders(app_data: &Path) -> Vec<Folder> {
    #[cfg(target_os = "android")]
    let defs = [
        ("internal", "Private", app_data.join("Private"), "internal"),
        ("external", "App storage", app_data.join("External"), "external"),
        ("music", "Music", app_data.join("Music"), "music"),
        ("recordings", "Recordings", app_data.join("Recordings"), "recordings"),
    ];
    #[cfg(not(target_os = "android"))]
    let defs = {
        let home = home_dir();
        let docs = home.join("Documents").join("Recorder Pro");
        let music = home.join("Music").join("Recorder Pro");
        let rec = home.join("Recordings").join("Recorder Pro");
        let internal = app_data.join("Recordings");
        [
            ("internal", "App Data", internal, "internal"),
            ("external", "Documents", docs, "external"),
            ("music", "Music", music, "music"),
            ("recordings", "Recordings", rec, "recordings"),
        ]
    };
    defs.iter()
        .map(|(id, name, path, kind)| Folder {
            id: id.to_string(),
            name: name.to_string(),
            path: path.to_string_lossy().to_string(),
            kind: kind.to_string(),
            removable: false,
        })
        .collect()
}

pub fn load_settings(path: &Path, app_data: &Path) -> SettingsMap {
    let mut base = default_settings();
    if let Ok(text) = fs::read_to_string(path) {
        if let Ok(Value::Object(saved)) = serde_json::from_str::<Value>(&text) {
            for (k, v) in saved {
                base.insert(k, v);
            }
        }
    }
    // 1.1.0: the old default metadata comment carried a marketing phrase. Profiles that still hold
    // that untouched default switch to the clean default; user-customised comments are kept.
    if get_str(&base, "pref_metadata_comment", "") == "Recorded offline with Recorder Pro." {
        base.insert("pref_metadata_comment".into(), json!("Recorded with Recorder Pro."));
    }
    let folders = folders_from_settings(&base, app_data);
    let mut folders_value = Vec::new();
    for f in &folders {
        if let Err(e) = fs::create_dir_all(&f.path) {
            eprintln!("[recpro] cannot create folder {}: {}", f.path, e);
        }
        folders_value.push(json!({
            "id": f.id, "name": f.name, "path": f.path, "kind": f.kind, "removable": f.removable
        }));
    }
    base.insert("folders".into(), Value::Array(folders_value));
    let saved_current = get_str(&base, "current_folder", "");
    // The current folder must be one of the folders we actually expose (built-in or custom).
    // A folder that merely exists on disk (for example the old default folder from a previous
    // branding/version) is not kept as the active target.
    if saved_current.is_empty() || !folders.iter().any(|f| f.path == saved_current) {
        let target_kind = match get_i64(&base, "pref_limit_to_sdcard_new", 3) {
            1 => "internal",
            2 => "external",
            3 => "music",
            _ => "recordings",
        };
        if let Some(f) = folders.iter().find(|f| f.kind == target_kind) {
            base.insert("current_folder".into(), json!(f.path));
        } else if let Some(f) = folders.first() {
            base.insert("current_folder".into(), json!(f.path));
        }
    }
    base
}

pub fn folders_from_settings(m: &SettingsMap, app_data: &Path) -> Vec<Folder> {
    let mut defaults = build_default_folders(app_data);
    let mut out: Vec<Folder> = Vec::new();
    if let Some(Value::Array(arr)) = m.get("folders") {
        for v in arr {
            if let Ok(f) = serde_json::from_value::<Folder>(v.clone()) {
                if f.kind != "custom" {
                    // Refresh default folder paths if username/home changed.
                    if let Some(d) = defaults.iter_mut().find(|d| d.id == f.id) {
                        d.name = f.name;
                        out.push(d.clone());
                        continue;
                    }
                }
                out.push(f);
            }
        }
    }
    for d in defaults {
        if !out.iter().any(|f| f.id == d.id) {
            out.push(d);
        }
    }
    out
}

pub fn current_folder(m: &SettingsMap, app_data: &Path) -> Option<PathBuf> {
    let folders = folders_from_settings(m, app_data);
    let cur = get_str(m, "current_folder", "");
    if !cur.is_empty() {
        if let Some(f) = folders.iter().find(|f| f.path == cur) {
            return Some(PathBuf::from(&f.path));
        }
    }
    let want = match get_i64(m, "pref_limit_to_sdcard_new", 3) {
        1 => "internal",
        2 => "external",
        3 => "music",
        _ => "recordings",
    };
    folders
        .iter()
        .find(|f| f.kind == want)
        .or_else(|| folders.first())
        .map(|f| PathBuf::from(&f.path))
}

pub fn current_folder_entry(m: &SettingsMap, app_data: &Path) -> Option<Folder> {
    let folders = folders_from_settings(m, app_data);
    let cur = get_str(m, "current_folder", "");
    folders.into_iter().find(|f| f.path == cur)
}

pub fn codec_is_video(ext: &str) -> bool {
    VIDEO_EXT.iter().any(|e| e.eq_ignore_ascii_case(ext))
}

pub fn is_media_ext(ext: &str) -> bool {
    AUDIO_EXT.iter().any(|e| e.eq_ignore_ascii_case(ext)) || VIDEO_EXT.iter().any(|e| e.eq_ignore_ascii_case(ext))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn name_formats_match_original_patterns() {
        let dt = Local.with_ymd_and_hms(2026, 12, 28, 15, 4, 9).unwrap();
        assert_eq!(name_for_now(0, dt), "20261228_150409");
        assert_eq!(name_for_now(1, dt), "2026-12-28 15.04.09");
        assert_eq!(name_for_now(2, dt), "2026-12-28 15h04m09s");
        assert!(name_for_now(3, dt).starts_with("28122026_030409_"));
        assert!(name_for_now(4, dt).starts_with("28-12-2026 03.04.09 "));
        assert!(name_for_now(5, dt).starts_with("28-12-2026 03h04m09s "));
    }

    #[test]
    fn sanitizes_bad_names() {
        assert_eq!(sanitize_name("  a/b:c*d? "), "a_b_c_d_");
        assert_eq!(sanitize_name("CON"), "_CON");
        assert_eq!(sanitize_name("..."), "untitled");
        assert_eq!(normalize_output_stem("take.mp3", "mp3"), "take");
        assert_eq!(normalize_output_stem("take.wav", "mp3"), "take");
        assert_eq!(normalize_output_stem("take.v2", "mp3"), "take.v2");
    }

    #[test]
    fn load_settings_migrates_legacy_default_comment() {
        let dir = std::env::temp_dir().join(format!("recpro_settings_test_{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("settings.json");
        fs::write(&path, r#"{"pref_metadata_comment":"Recorded offline with Recorder Pro.","custom_key":1}"#).unwrap();
        let m = load_settings(&path, &dir);
        assert_eq!(get_str(&m, "pref_metadata_comment", ""), "Recorded with Recorder Pro.");
        assert_eq!(m.get("custom_key"), Some(&json!(1)));
        // A user-customised comment is kept as-is.
        fs::write(&path, r#"{"pref_metadata_comment":"My studio"}"#).unwrap();
        let m2 = load_settings(&path, &dir);
        assert_eq!(get_str(&m2, "pref_metadata_comment", ""), "My studio");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn stretch_ratios_are_consistent() {
        let neutral = StretchParams::default();
        assert!(neutral.is_neutral());
        let (t, p, d) = neutral.ratios();
        assert!((t - 1.0).abs() < 1e-6);
        assert!((p - 1.0).abs() < 1e-6);
        assert!((d - 1.0).abs() < 1e-6);
        let tempo = StretchParams { tempo: 100.0, ..Default::default() };
        let (t2, p2, d2) = tempo.ratios();
        assert!((t2 - 2.0).abs() < 1e-6);
        assert!((p2 - 1.0).abs() < 1e-6);
        assert!((d2 - 0.5).abs() < 1e-6);
        let octave = StretchParams { pitch: 12.0, ..Default::default() };
        let (_, p3, _) = octave.ratios();
        assert!((p3 - 2.0).abs() < 1e-6);
    }
}

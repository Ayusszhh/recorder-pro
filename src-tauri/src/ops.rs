use crate::audio::RecordedFile;
use crate::ffmpeg::{
    codec_output_args, encode_args, measure_max_volume_db, output_channel_count, probe_duration_ms, read_tags, run_simple, run_with_progress, stretch_filter, write_metadata, CoverMode, TagValues,
};
use crate::settings::*;
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncodeOpts {
    #[serde(default)]
    pub filename: Option<String>,
    pub codec: i32,
    pub frequency: u32,
    pub config: i32,
    pub bitrate: u32,
    pub quality: u32,
    #[serde(default)]
    pub delete_original: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditRequest {
    pub op: String,
    pub paths: Vec<String>,
    #[serde(default)]
    pub begin_ms: u64,
    #[serde(default)]
    pub end_ms: u64,
    #[serde(default)]
    pub stretch: Option<StretchIn>,
    /// Optional length in milliseconds for operations that take one (fade duration, inserted silence).
    #[serde(default)]
    pub duration_ms: u64,
    /// Optional named preset (cleanup: light / medium / strong / voice).
    #[serde(default)]
    pub preset: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct StretchIn {
    #[serde(default)]
    pub tempo: f32,
    #[serde(default)]
    pub pitch: f32,
    #[serde(default)]
    pub rate: f32,
    #[serde(default)]
    pub speech: bool,
}

impl From<StretchIn> for StretchParams {
    fn from(s: StretchIn) -> Self {
        StretchParams { tempo: s.tempo, pitch: s.pitch, rate: s.rate, speech: s.speech }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct OperationResult {
    pub output: String,
    pub warning: Option<String>,
    pub deleted_original: bool,
}

pub fn stamp_nanos() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0)
}

pub fn settings_stretch(m: &SettingsMap) -> StretchParams {
    StretchParams {
        tempo: get_f64(m, "tempovalue", 0.0) as f32,
        pitch: get_f64(m, "pitchvalue", 0.0) as f32,
        rate: get_f64(m, "ratevalue", 0.0) as f32,
        speech: get_bool(m, "speechvalue", false),
    }
}

fn path_str(p: &Path) -> String {
    p.to_string_lossy().to_string()
}

fn move_into_place(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Cannot create destination folder: {}", e))?;
    }
    match fs::rename(src, dst) {
        Ok(_) => Ok(()),
        Err(_) => {
            fs::copy(src, dst).map_err(|e| format!("Cannot write output file: {}", e))?;
            fs::remove_file(src).ok();
            Ok(())
        }
    }
}

fn default_stem(op: &str, paths: &[String]) -> String {
    let first = paths.first().cloned().unwrap_or_default();
    let p = Path::new(&first);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("recording").to_string();
    match op {
        "cut" => format!("{}_cut", stem),
        "crop" => format!("{}_crop", stem),
        "merge" => format!("merged_{}", Local::now().format("%Y%m%d_%H%M%S")),
        "concat" => format!("{}_concat", stem),
        "stretch" => format!("{}_stretch", stem),
        "fadein" => format!("{}_fadein", stem),
        "fadeout" => format!("{}_fadeout", stem),
        "normalize" => format!("{}_normalized", stem),
        "reverse" => format!("{}_reversed", stem),
        "silence" => format!("{}_silence", stem),
        "cleanup" => format!("{}_clean", stem),
        "ringtone" => format!("{}_ringtone", stem),
        _ => stem,
    }
}

/// Fade length for fadein/fadeout: the requested length, or an automatic length of
/// 1.5 s / a quarter of the file (whichever is shorter), clamped to the file length.
fn fade_duration_ms(total_ms: u64, requested_ms: u64) -> u64 {
    let auto = ((total_ms as f64) * 0.25).min(1500.0).round() as u64;
    let want = if requested_ms > 0 { requested_ms } else { auto };
    want.clamp(20, total_ms.max(20))
}

/// Gain in dB to bring a measured peak up/down to -1 dBFS (capped at +-40 dB).
fn normalize_gain_db(peak_db: f64) -> f64 {
    (-1.0 - peak_db).clamp(-40.0, 40.0)
}

/// Filter chain for the cleanup presets (light / medium / strong / voice).
fn cleanup_chain(preset: Option<&str>) -> &'static str {
    match preset.unwrap_or("medium") {
        "light" => "highpass=f=60,afftdn=nr=6:nf=-45",
        "strong" => "highpass=f=100,afftdn=nr=18:nf=-32",
        // No makeup gain in the voice preset: it would lift the noise floor back up.
        "voice" => "highpass=f=85,afftdn=nr=12:nf=-40,equalizer=f=3000:t=q:w=1.2:g=2,acompressor=threshold=-18dB:ratio=3:attack=10:release=150",
        _ => "highpass=f=80,afftdn=nr=12:nf=-38",
    }
}

pub fn build_edit_args(
    ffmpeg: &Path,
    req: &EditRequest,
    opts: &EncodeOpts,
    tmp: &Path,
    total_ms: &mut u64,
) -> Result<Vec<String>, String> {
    if req.paths.is_empty() {
        return Err("No source file selected.".into());
    }
    for p in &req.paths {
        if !Path::new(p).is_file() {
            return Err(format!("Source file not found: {}", p));
        }
    }
    let src = &req.paths[0];
    let op = req.op.as_str();
    let freq = opts.frequency.clamp(8000, 96000);
    let channels = output_channel_count(opts.config);
    let layout = if channels == 1 { "mono" } else { "stereo" };

    // Fail early for unavailable codecs (Speex).
    let _ = codec_output_args(opts.codec, opts.bitrate, opts.quality)?;
    let enc = encode_args(opts.codec, opts.frequency, opts.config, opts.bitrate, opts.quality)?;

    let mut args: Vec<String> = vec!["-y".into()];
    let dur = probe_duration_ms(ffmpeg, Path::new(src));

    match op {
        "convert" | "ringtone" => {
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            args.extend(enc);
            *total_ms = dur;
        }
        "crop" | "cut" => {
            let b = req.begin_ms.min(dur.max(req.begin_ms));
            let e = req.end_ms.min(dur.max(req.end_ms));
            if e <= b || e.saturating_sub(b) < 20 {
                return Err("Selection is empty. Drag on the waveform or set a valid range.".into());
            }
            if dur > 0 && b >= dur {
                return Err("Selection starts after the end of the file.".into());
            }
            if op == "crop" {
                args.extend(["-i".into(), src.clone(), "-vn".into()]);
                if !(b == 0 && (dur == 0 || e >= dur)) {
                    let graph = format!("[0:a]atrim=start={:.3}:end={:.3},asetpts=PTS-STARTPTS[out]", b as f64 / 1000.0, e as f64 / 1000.0);
                    args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
                }
                args.extend(enc);
                *total_ms = e.saturating_sub(b);
            } else {
                if dur > 0 && b == 0 && e >= dur {
                    return Err("Cannot cut the entire file. Use Delete instead.".into());
                }
                args.extend(["-i".into(), src.clone(), "-vn".into()]);
                let bsec = b as f64 / 1000.0;
                let esec = e as f64 / 1000.0;
                let dsec = dur as f64 / 1000.0;
                if b == 0 {
                    let graph = format!("[0:a]atrim=start={:.3},asetpts=PTS-STARTPTS[out]", esec);
                    args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
                } else if dur > 0 && e >= dur {
                    let graph = format!("[0:a]atrim=end={:.3},asetpts=PTS-STARTPTS[out]", bsec);
                    args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
                } else {
                    let graph = format!(
                        "[0:a]atrim=start=0:end={:.3},asetpts=PTS-STARTPTS[a0];[0:a]atrim=start={:.3}:end={:.3},asetpts=PTS-STARTPTS[a1];[a0][a1]concat=n=2:v=0:a=1[out]",
                        bsec, esec, dsec
                    );
                    args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
                }
                args.extend(enc);
                *total_ms = dur.saturating_sub(e.saturating_sub(b));
            }
        }
        "concat" | "merge" => {
            if req.paths.len() < 2 {
                return Err(if op == "concat" { "Add at least two files to concatenate.".into() } else { "Select at least two files to merge.".into() });
            }
            let mut graph = String::new();
            let mut labels = String::new();
            let mut total = 0u64;
            let mut max_dur = 0u64;
            for (i, p) in req.paths.iter().enumerate() {
                args.extend(["-i".into(), p.clone()]);
                let d = probe_duration_ms(ffmpeg, Path::new(p));
                if d == 0 {
                    return Err(format!("Cannot read audio from {}", p));
                }
                total = total.saturating_add(d);
                max_dur = max_dur.max(d);
                graph.push_str(&format!("[{}:a]aresample={},aformat=sample_fmts=fltp:channel_layouts={}[a{}];", i, freq, layout, i));
                labels.push_str(&format!("[a{}]", i));
            }
            if op == "concat" {
                graph.push_str(&format!("{}concat=n={}:v=0:a=1[out]", labels, req.paths.len()));
                *total_ms = total;
            } else {
                graph.push_str(&format!("{}amix=inputs={}:duration=longest:normalize=0,alimiter=limit=0.95[out]", labels, req.paths.len()));
                *total_ms = max_dur;
            }
            args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
            args.extend(enc);
        }
        "stretch" => {
            let stretch: StretchParams = req.stretch.clone().unwrap_or_default().into();
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            let graph = format!("[0:a]{}[out]", stretch_filter(ffmpeg, src, &stretch));
            args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
            args.extend(enc);
            let (_, _, factor) = stretch.ratios();
            *total_ms = (dur as f64 * factor).round() as u64;
        }
        "fadein" | "fadeout" => {
            if dur == 0 {
                return Err("Could not read the audio length for this fade.".into());
            }
            let d_ms = fade_duration_ms(dur, req.duration_ms);
            let d = d_ms as f64 / 1000.0;
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            let filter = if op == "fadein" {
                format!("[0:a]afade=t=in:st=0:d={:.3}[out]", d)
            } else {
                let start = dur.saturating_sub(d_ms) as f64 / 1000.0;
                format!("[0:a]afade=t=out:st={:.3}:d={:.3}[out]", start, d)
            };
            args.extend(["-filter_complex".into(), filter, "-map".into(), "[out]".into()]);
            args.extend(enc);
            *total_ms = dur;
        }
        "normalize" => {
            if dur == 0 {
                return Err("Could not read the audio length for normalization.".into());
            }
            let peak = measure_max_volume_db(ffmpeg, Path::new(src))
                .ok_or_else(|| "The audio is silent or its level could not be measured, so nothing was normalized.".to_string())?;
            // Peak normalization to -1 dBFS, capped so very quiet noise is not blown up endlessly.
            let gain_db = normalize_gain_db(peak);
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            let graph = format!("[0:a]volume={:.2}dB[out]", gain_db);
            args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
            args.extend(enc);
            *total_ms = dur;
        }
        "reverse" => {
            if dur == 0 {
                return Err("Could not read the audio length for reversing.".into());
            }
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            args.extend(["-filter_complex".into(), "[0:a]areverse[out]".into(), "-map".into(), "[out]".into()]);
            args.extend(enc);
            *total_ms = dur;
        }
        "silence" => {
            if dur == 0 {
                return Err("Could not read the audio length for inserting silence.".into());
            }
            let add_ms = req.duration_ms.clamp(10, 3_600_000);
            let pos = req.begin_ms.min(dur);
            let add_s = add_ms as f64 / 1000.0;
            let pos_s = pos as f64 / 1000.0;
            let base = format!("aresample={},aformat=sample_fmts=fltp:channel_layouts={}", freq, layout);
            let sil = format!("anullsrc=r={}:cl={},atrim=duration={:.3},asetpts=PTS-STARTPTS[sil]", freq, layout, add_s);
            let graph = if pos == 0 {
                format!("[0:a]{}[tail];{};[sil][tail]concat=n=2:v=0:a=1[out]", base, sil)
            } else if pos >= dur {
                format!("[0:a]{}[head];{};[head][sil]concat=n=2:v=0:a=1[out]", base, sil)
            } else {
                format!(
                    "[0:a]{},asplit=2[s0][s1];[s0]atrim=start=0:end={:.3},asetpts=PTS-STARTPTS[head];[s1]atrim=start={:.3},asetpts=PTS-STARTPTS[tail];{};[head][sil][tail]concat=n=3:v=0:a=1[out]",
                    base, pos_s, pos_s, sil
                )
            };
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
            args.extend(enc);
            *total_ms = dur.saturating_add(add_ms);
        }
        "cleanup" => {
            if dur == 0 {
                return Err("Could not read the audio length for cleanup.".into());
            }
            let chain = cleanup_chain(req.preset.as_deref());
            args.extend(["-i".into(), src.clone(), "-vn".into()]);
            let graph = format!("[0:a]{}[out]", chain);
            args.extend(["-filter_complex".into(), graph, "-map".into(), "[out]".into()]);
            args.extend(enc);
            *total_ms = dur;
        }
        _ => return Err(format!("Unknown operation: {}", op)),
    }
    args.push(path_str(tmp));
    Ok(args)
}

/// Runs a conversion/edit operation. Writes to a work file, validates it, then moves
/// it to a unique final path in `folder`. Returns the final path.
pub fn execute_edit(
    ffmpeg: &Path,
    req: &EditRequest,
    opts: &EncodeOpts,
    folder: &Path,
    work_dir: &Path,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(f64),
) -> Result<PathBuf, String> {
    let ext = codec_ext(opts.codec);
    let stem = match &opts.filename {
        Some(n) if !n.trim().is_empty() => normalize_output_stem(n, ext),
        _ => normalize_output_stem(&default_stem(&req.op, &req.paths), ext),
    };
    let _ = fs::create_dir_all(folder);
    let _ = fs::create_dir_all(work_dir);
    let final_path = unique_path(folder, &stem, ext);
    let tmp = work_dir.join(format!("work_{}.{}", stamp_nanos(), ext));
    let mut total_ms = 0u64;
    let args = match build_edit_args(ffmpeg, req, opts, &tmp, &mut total_ms) {
        Ok(a) => a,
        Err(e) => return Err(e),
    };
    if let Err(e) = run_with_progress(ffmpeg, &args, total_ms, cancel, &mut on_progress) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    on_progress(1.0);
    let dur = probe_duration_ms(ffmpeg, &tmp);
    let meta = fs::metadata(&tmp).map(|m| m.len()).unwrap_or(0);
    if !tmp.is_file() || meta == 0 || dur == 0 {
        let _ = fs::remove_file(&tmp);
        return Err("The result could not be read back, so no file was created and your original was kept.".into());
    }
    if let Err(e) = move_into_place(&tmp, &final_path) {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(final_path)
}

pub fn default_tags(m: &SettingsMap) -> TagValues {
    TagValues {
        title: None,
        artist: Some(get_str(m, "pref_metadata_artist", "Recorder Pro")),
        album: Some(get_str(m, "pref_metadata_album", "Recorded with Recorder Pro")),
        comment: Some(get_str(m, "pref_metadata_comment", "")),
    }
}

pub fn apply_default_metadata(ffmpeg: &Path, cache: &Path, m: &SettingsMap, path: &Path) -> Result<(), String> {
    if !get_bool(m, "pref_metadata", true) {
        return Ok(());
    }
    let mut tags = default_tags(m);
    let cover_raw = get_str(m, "pref_metadata_cover", "");
    let cover_path = PathBuf::from(&cover_raw);
    let cover_mode = if !cover_raw.is_empty() && cover_path.is_file() { CoverMode::Replace(&cover_path) } else { CoverMode::Keep };
    // New recordings have no title metadata: use the file stem.
    if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
        tags.title = Some(stem.to_string());
    }
    write_metadata(ffmpeg, path, &tags, cover_mode, &cache.join("work"))
}

fn salvage_wav(temp: &Path, folder: &Path, stem: &str) -> Option<PathBuf> {
    let target = unique_path(folder, &format!("{}_unconverted", stem), "wav");
    if move_into_place(temp, &target).is_ok() {
        Some(target)
    } else {
        None
    }
}

#[derive(Debug, Clone)]
pub struct RecMeta {
    pub preview: bool,
    pub target: Option<PathBuf>,
    pub stem: String,
    pub codec: i32,
    pub frequency: u32,
    pub config: i32,
    pub bitrate: u32,
    pub quality: u32,
    pub backing_used: bool,
}

/// Finalizes a recorded WAV into the target file. Applies metadata and auto-conversion.
pub fn finalize_recording(
    ffmpeg: &Path,
    cache: &Path,
    m: &SettingsMap,
    recorded: &RecordedFile,
    meta: &RecMeta,
) -> Result<(PathBuf, Option<String>), String> {
    let target = meta.target.clone().ok_or_else(|| "Missing recording destination.".to_string())?;
    let folder = target.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
    if !folder.is_dir() {
        let _ = fs::create_dir_all(&folder);
    }
    let target_channels = output_channel_count(meta.config) as u16;
    let direct = meta.codec == 1 && recorded.actual_rate == meta.frequency && recorded.actual_channels == target_channels;
    let mut warning: Option<String> = None;
    let mut metadata_done = false;

    if direct {
        if let Err(e) = move_into_place(&recorded.temp_wav, &target) {
            return Err(format!("The recording could not be saved: {}", e));
        }
    } else {
        let mut args: Vec<String> = vec!["-i".into(), path_str(&recorded.temp_wav), "-vn".into()];
        let enc = match encode_args(meta.codec, meta.frequency, meta.config, meta.bitrate, meta.quality) {
            Ok(e) => e,
            Err(e) => {
                let kept = salvage_wav(&recorded.temp_wav, &folder, &meta.stem);
                return Err(match kept {
                    Some(p) => format!("{} The uncompressed recording was kept as {}.", e, p.file_name().unwrap_or_default().to_string_lossy()),
                    None => format!("{} The recording could not be converted.", e),
                });
            }
        };
        args.extend(enc);
        // Vorbis comments belong in the initial encode: remuxing short Ogg Vorbis files with
        // stream copy corrupts their final granule position in FFmpeg 9.1.
        if meta.codec == 3 && get_bool(m, "pref_metadata", true) {
            let mut tags = default_tags(m);
            tags.title = Some(meta.stem.clone());
            for (k, v) in [("title", &tags.title), ("artist", &tags.artist), ("album", &tags.album), ("comment", &tags.comment)] {
                if let Some(val) = v {
                    args.push("-metadata".into());
                    args.push(format!("{}={}", k, val.replace(['\r', '\n'], " ")));
                }
            }
            metadata_done = true;
        }
        args.push(path_str(&target));
        let run = run_simple(ffmpeg, &args);
        if let Err(e) = run {
            let _ = fs::remove_file(&target);
            let kept = salvage_wav(&recorded.temp_wav, &folder, &meta.stem);
            return Err(match kept {
                Some(p) => format!(
                    "Encoding {} failed: {}. The uncompressed recording was kept as {}.",
                    codec_ext(meta.codec).to_uppercase(),
                    e,
                    p.file_name().unwrap_or_default().to_string_lossy()
                ),
                None => format!("Encoding failed: {}.", e),
            });
        }
        let dur = probe_duration_ms(ffmpeg, &target);
        let size = fs::metadata(&target).map(|md| md.len()).unwrap_or(0);
        if !target.is_file() || size == 0 || dur == 0 {
            let _ = fs::remove_file(&target);
            let kept = salvage_wav(&recorded.temp_wav, &folder, &meta.stem);
            return Err(match kept {
                Some(p) => format!("The converted recording could not be read back. The uncompressed recording was kept as {}.", p.file_name().unwrap_or_default().to_string_lossy()),
                None => "The converted recording could not be read back, and the recording could not be saved.".into(),
            });
        }
        let _ = fs::remove_file(&recorded.temp_wav);
    }

    if get_bool(m, "pref_metadata", true) && !metadata_done {
        if let Err(e) = apply_default_metadata(ffmpeg, cache, m, &target) {
            warning = Some(format!("File saved, but metadata could not be written: {}", e));
        }
    }

    let mut primary = target.clone();

    if get_bool(m, "pref_auto_convert", false) {
        let convert_codec = get_i64(m, "pref_convert_codec", 2) as i32;
        let convert_opts = EncodeOpts {
            filename: None,
            codec: convert_codec,
            frequency: get_i64(m, "pref_convert_frequence", 44100) as u32,
            config: get_i64(m, "pref_convert_configuration", 1) as i32,
            bitrate: get_i64(m, "pref_convert_bitrate", 128) as u32,
            quality: get_i64(m, "pref_convert_quality", 7) as u32,
            delete_original: get_bool(m, "pref_convert_delete", false),
        };
        let req = EditRequest { op: "convert".into(), paths: vec![path_str(&target)], begin_ms: 0, end_ms: 0, stretch: None, duration_ms: 0, preset: None };
        let never = AtomicBool::new(false);
        match execute_edit(ffmpeg, &req, &convert_opts, &folder, &cache.join("work"), &never, |_| {}) {
            Ok(converted) => {
                if get_bool(m, "pref_metadata", true) {
                    let _ = apply_default_metadata(ffmpeg, cache, m, &converted);
                }
                primary = converted.clone();
                if convert_opts.delete_original {
                    let ok = probe_duration_ms(ffmpeg, &converted) > 0;
                    if ok {
                        match fs::remove_file(&target) {
                            Ok(_) => {}
                            Err(e) => {
                                let msg = format!("Converted file was created, but the original {} could not be deleted: {}. Both files were kept.", target.file_name().unwrap_or_default().to_string_lossy(), e);
                                warning = Some(match warning { Some(w) => format!("{} {}", w, msg), None => msg });
                            }
                        }
                    } else {
                        warning = Some("Converted file could not be verified, so the original was kept.".into());
                    }
                }
            }
            Err(e) => {
                warning = Some(format!("Automatic conversion failed: {}. The original recording was kept.", e));
            }
        }
    }

    Ok((primary, warning))
}

pub fn copy_verify(src: &Path, dst: &Path) -> Result<u64, String> {
    let meta = fs::metadata(src).map_err(|e| format!("Cannot read {}: {}", src.display(), e))?;
    if !meta.is_file() {
        return Err("Not a file.".into());
    }
    fs::copy(src, dst).map_err(|e| format!("Cannot copy {}: {}", src.display(), e))?;
    let dm = fs::metadata(dst).map_err(|e| format!("Cannot verify copy: {}", e))?;
    if dm.len() != meta.len() || !files_identical(src, dst).map_err(|e| format!("Cannot verify copy: {}", e))? {
        let _ = fs::remove_file(dst);
        return Err(format!("Copy verification failed for {}.", src.file_name().unwrap_or_default().to_string_lossy()));
    }
    Ok(dm.len())
}

pub fn files_identical(a: &Path, b: &Path) -> Result<bool, String> {
    use std::io::Read;
    let mut fa = fs::File::open(a).map_err(|e| e.to_string())?;
    let mut fb = fs::File::open(b).map_err(|e| e.to_string())?;
    let mut ba = vec![0u8; 64 * 1024];
    let mut bb = vec![0u8; 64 * 1024];
    loop {
        let na = fa.read(&mut ba).map_err(|e| e.to_string())?;
        let nb = fb.read(&mut bb).map_err(|e| e.to_string())?;
        if na != nb {
            return Ok(false);
        }
        if na == 0 {
            return Ok(true);
        }
        if ba[..na] != bb[..nb] {
            return Ok(false);
        }
    }
}

/// Writes metadata after user edit, optionally removing embedded art.
pub fn save_file_metadata(
    ffmpeg: &Path,
    cache: &Path,
    path: &Path,
    tags: &TagValues,
    cover_mode: &str,
    cover_path: Option<&Path>,
) -> Result<(), String> {
    let mode = match cover_mode {
        "replace" => match cover_path {
            Some(p) if p.is_file() => CoverMode::Replace(p),
            _ => CoverMode::Keep,
        },
        "remove" => CoverMode::Remove,
        _ => CoverMode::Keep,
    };
    write_metadata(ffmpeg, path, tags, mode, &cache.join("work"))
}

/// Reads tags, also returning a fallback artist/album/comment for format probes.
pub fn tags_with_defaults(ffmpeg: &Path, path: &Path) -> TagValues {
    let _ = read_tags;
    read_tags(ffmpeg, path)
}

pub fn convert_for_ringtone(ffmpeg: &Path, cache: &Path, folder: &Path, src: &Path) -> Result<PathBuf, String> {
    let ring_dir = folder.join("Ringtones");
    fs::create_dir_all(&ring_dir).map_err(|e| format!("Cannot create Ringtones folder: {}", e))?;
    let opts = EncodeOpts { filename: None, codec: 2, frequency: 44100, config: 1, bitrate: 192, quality: 7, delete_original: false };
    let req = EditRequest { op: "ringtone".into(), paths: vec![path_str(src)], begin_ms: 0, end_ms: 0, stretch: None, duration_ms: 0, preset: None };
    let never = AtomicBool::new(false);
    execute_edit(ffmpeg, &req, &opts, &ring_dir, &cache.join("work"), &never, |_| {})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_ops_have_distinct_default_stems() {
        let paths = vec!["C:/Music/take.wav".to_string()];
        assert_eq!(default_stem("fadein", &paths), "take_fadein");
        assert_eq!(default_stem("fadeout", &paths), "take_fadeout");
        assert_eq!(default_stem("normalize", &paths), "take_normalized");
        assert_eq!(default_stem("reverse", &paths), "take_reversed");
        assert_eq!(default_stem("silence", &paths), "take_silence");
        assert_eq!(default_stem("cleanup", &paths), "take_clean");
    }

    #[test]
    fn fade_uses_auto_or_requested_length_and_fits_file() {
        assert_eq!(fade_duration_ms(20_000, 0), 1500);
        assert_eq!(fade_duration_ms(4_000, 0), 1000);
        assert_eq!(fade_duration_ms(2_000, 0), 500);
        assert_eq!(fade_duration_ms(20_000, 800), 800);
        assert_eq!(fade_duration_ms(1_000, 5_000), 1000);
        assert_eq!(fade_duration_ms(10, 0), 20);
    }

    #[test]
    fn normalize_gain_targets_minus_one_dbfs() {
        assert!((normalize_gain_db(-12.0) - 11.0).abs() < 1e-9);
        assert!((normalize_gain_db(-0.1) - (-0.9)).abs() < 1e-9);
        assert_eq!(normalize_gain_db(-80.0), 40.0);
        assert_eq!(normalize_gain_db(0.0), -1.0);
    }

    #[test]
    fn cleanup_presets_map_to_expected_filters() {
        assert!(cleanup_chain(Some("light")).contains("afftdn=nr=6"));
        assert!(cleanup_chain(None).contains("afftdn=nr=12"));
        assert!(cleanup_chain(Some("medium")).contains("highpass=f=80"));
        assert!(cleanup_chain(Some("strong")).contains("nr=18"));
        let v = cleanup_chain(Some("voice"));
        assert!(v.contains("equalizer") && v.contains("acompressor"));
        assert_eq!(cleanup_chain(Some("unknown")), cleanup_chain(Some("medium")));
    }
}

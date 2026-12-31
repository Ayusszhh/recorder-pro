use crate::settings::StretchParams;
use base64::Engine;
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn hidden_command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    #[cfg(target_os = "android")]
    {
        // The bundled FFmpeg executable (libffmpeg.so) links against libc++_shared.so which
        // lives next to it in the app's native library directory.
        if let Some(dir) = crate::android::native_lib_dir() {
            cmd.env("LD_LIBRARY_PATH", dir);
        }
    }
    cmd
}

pub fn find_ffmpeg(resource_dir: Option<&Path>) -> PathBuf {
    #[cfg(target_os = "android")]
    {
        let _ = resource_dir;
        if let Ok(p) = std::env::var("RECPRO_FFMPEG") {
            let pb = PathBuf::from(p);
            if pb.is_file() {
                return pb;
            }
        }
        if let Some(dir) = crate::android::native_lib_dir() {
            let pb = dir.join("libffmpeg.so");
            if pb.is_file() {
                return pb;
            }
        }
        return PathBuf::from("libffmpeg.so");
    }
    #[cfg(not(target_os = "android"))]
    {
    if let Ok(p) = std::env::var("RECPRO_FFMPEG") {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return pb;
        }
    }
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(rd) = resource_dir {
        candidates.push(rd.join("bin").join("ffmpeg.exe"));
        candidates.push(rd.join("resources").join("bin").join("ffmpeg.exe"));
        candidates.push(rd.join("ffmpeg.exe"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("bin").join("ffmpeg.exe"));
            candidates.push(dir.join("resources").join("bin").join("ffmpeg.exe"));
            candidates.push(dir.join("ffmpeg.exe"));
            candidates.push(dir.join("_up_").join("resources").join("bin").join("ffmpeg.exe"));
        }
    }
    candidates.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join("bin").join("ffmpeg.exe"));
    for c in candidates {
        if c.is_file() {
            return c;
        }
    }
    PathBuf::from("ffmpeg")
    }
}

pub fn parse_duration_ms(text: &str) -> u64 {
    for line in text.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("Duration:") {
            let token = rest.trim().split(',').next().unwrap_or("").trim();
            if token.eq_ignore_ascii_case("N/A") {
                return 0;
            }
            let parts: Vec<&str> = token.split(':').collect();
            if parts.len() == 3 {
                let h: f64 = parts[0].parse().unwrap_or(0.0);
                let m: f64 = parts[1].parse().unwrap_or(0.0);
                let s: f64 = parts[2].parse().unwrap_or(0.0);
                let total = (h * 3600.0 + m * 60.0 + s) * 1000.0;
                if total.is_finite() && total >= 0.0 {
                    return total.round() as u64;
                }
            }
        }
    }
    0
}

pub fn probe_output(ffmpeg: &Path, path: &Path) -> String {
    let out = hidden_command(ffmpeg)
        .args(["-hide_banner", "-i"])
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output();
    match out {
        Ok(o) => String::from_utf8_lossy(&o.stderr).to_string(),
        Err(_) => String::new(),
    }
}

pub fn probe_duration_ms(ffmpeg: &Path, path: &Path) -> u64 {
    parse_duration_ms(&probe_output(ffmpeg, path))
}

/// Measures the peak sample level of a file in dBFS using FFmpeg's volumedetect filter.
/// Returns None for digital silence or unreadable audio.
pub fn measure_max_volume_db(ffmpeg: &Path, path: &Path) -> Option<f64> {
    let out = hidden_command(ffmpeg)
        .args(["-hide_banner", "-nostats", "-i"])
        .arg(path)
        .args(["-vn", "-af", "volumedetect", "-f", "null", "-"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stderr);
    for line in text.lines() {
        if let Some(pos) = line.find("max_volume:") {
            let rest = line[pos + "max_volume:".len()..].trim();
            let num = rest.split_whitespace().next()?;
            if let Ok(v) = num.parse::<f64>() {
                if v.is_finite() && v > -90.0 {
                    return Some(v);
                }
            }
            return None;
        }
    }
    None
}

#[derive(Debug, Clone, Default)]
pub struct TagValues {
    pub title: Option<String>,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub comment: Option<String>,
}

impl TagValues {
    pub fn map(&self) -> HashMap<String, String> {
        let mut m = HashMap::new();
        if let Some(v) = &self.title {
            m.insert("title".into(), v.clone());
        }
        if let Some(v) = &self.artist {
            m.insert("artist".into(), v.clone());
        }
        if let Some(v) = &self.album {
            m.insert("album".into(), v.clone());
        }
        if let Some(v) = &self.comment {
            m.insert("comment".into(), v.clone());
        }
        m
    }
}

pub fn parse_tags(text: &str) -> TagValues {
    let mut t = TagValues::default();
    let mut in_metadata = false;
    for raw in text.lines() {
        let line = raw.trim_end();
        let trimmed = line.trim();
        if trimmed == "Metadata:" {
            in_metadata = true;
            continue;
        }
        if !in_metadata {
            continue;
        }
        if trimmed.is_empty() || trimmed.starts_with("Duration:") || trimmed.starts_with("Stream #") {
            in_metadata = false;
            continue;
        }
        if let Some((key, value)) = trimmed.split_once(':') {
            let k = key.trim().to_lowercase();
            let v = value.trim().to_string();
            let target = match k.as_str() {
                "title" => Some(&mut t.title),
                "artist" => Some(&mut t.artist),
                "album" => Some(&mut t.album),
                "comment" | "description" => Some(&mut t.comment),
                _ => None,
            };
            if let Some(slot) = target {
                if slot.is_none() && !v.is_empty() {
                    *slot = Some(v);
                }
            }
        }
    }
    t
}

pub fn read_tags(ffmpeg: &Path, path: &Path) -> TagValues {
    parse_tags(&probe_output(ffmpeg, path))
}

fn mime_from_bytes(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if bytes.starts_with(&[0xFF, 0xD8]) {
        "image/jpeg"
    } else if bytes.starts_with(b"GIF8") {
        "image/gif"
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

pub fn image_to_data_url(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Cannot read image: {}", e))?;
    if bytes.is_empty() {
        return Err("Image file is empty.".into());
    }
    if bytes.len() > 12 * 1024 * 1024 {
        return Err("Image is too large (max 12 MB).".into());
    }
    let mime = mime_from_bytes(&bytes);
    Ok(format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// Extract embedded cover art as a data URL, if the container has one.
pub fn extract_cover_data_url(ffmpeg: &Path, path: &Path, cache: &Path) -> Option<String> {
    let _ = fs::create_dir_all(cache);
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_nanos();
    let out = cache.join(format!("cover_probe_{}.jpg", stamp));
    let status = hidden_command(ffmpeg)
        .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
        .arg(path)
        .args(["-an", "-c:v", "copy", "-frames:v", "1", "-f", "image2"])
        .arg(&out)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .ok()?;
    if !status.success() {
        let _ = fs::remove_file(&out);
        return None;
    }
    let res = image_to_data_url(&out).ok();
    let _ = fs::remove_file(&out);
    res
}

pub enum CoverMode<'a> {
    Keep,
    Remove,
    Replace(&'a Path),
}

fn container_supports_cover(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).as_deref(),
        Some("mp3") | Some("m4a") | Some("flac")
    )
}

pub fn write_metadata(
    ffmpeg: &Path,
    path: &Path,
    tags: &TagValues,
    cover: CoverMode<'_>,
    work_dir: &Path,
) -> Result<(), String> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("bin").to_string();
    let _ = fs::create_dir_all(work_dir);
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let tmp = work_dir.join(format!("meta_{}.{}", stamp, ext));
    let supports_cover = container_supports_cover(path);
    let is_ogg_vorbis = ext.eq_ignore_ascii_case("ogg");
    let old_dur = probe_duration_ms(ffmpeg, path);
    let mut attempt = 0;
    // Stream-copying very short Vorbis streams can wrap the final Ogg granule position
    // (duration jumps by ~2^32 samples). If that happens, re-encode the tiny file instead.
    let mut ogg_reencode = false;
    loop {
        attempt += 1;
        let use_cover = attempt == 1 && supports_cover && !ogg_reencode;
        let mut args: Vec<String> = vec!["-y".into(), "-hide_banner".into(), "-loglevel".into(), "error".into(), "-i".into(), path.to_string_lossy().to_string()];
        let mut cover_input = false;
        if use_cover {
            if let CoverMode::Replace(c) = &cover {
                if c.is_file() {
                    args.push("-i".into());
                    args.push(c.to_string_lossy().to_string());
                    cover_input = true;
                }
            }
        }
        if ogg_reencode {
            // Drop inherited Vorbis comments: with libvorbis, -map_metadata 0 overrides the
            // explicit -metadata fields below, so start clean and write the requested tags.
            args.extend(["-map".into(), "0:a".into(), "-c:a".into(), "libvorbis".into(), "-q:a".into(), "6".into(), "-map_metadata".into(), "-1".into()]);
        } else {
            match (&cover, use_cover) {
                (CoverMode::Keep, _) => {
                    args.extend(["-map".into(), "0".into(), "-c".into(), "copy".into()]);
                }
                (CoverMode::Remove, _) => {
                    args.extend(["-map".into(), "0:a".into(), "-c:a".into(), "copy".into(), "-map_metadata".into(), "0".into()]);
                }
                (CoverMode::Replace(_), true) if cover_input => {
                    args.extend([
                        "-map".into(), "0:a".into(), "-map".into(), "1:v".into(), "-c:a".into(), "copy".into(), "-c:v".into(), "mjpeg".into(),
                        "-disposition:v:0".into(), "attached_pic".into(), "-map_metadata".into(), "0".into(),
                    ]);
                }
                _ => {
                    // Tags only, drop any existing cover stream.
                    args.extend(["-map".into(), "0:a".into(), "-c:a".into(), "copy".into(), "-map_metadata".into(), "0".into()]);
                }
            }
        }
        let mut any = false;
        let fields = [("title", &tags.title), ("artist", &tags.artist), ("album", &tags.album), ("comment", &tags.comment)];
        for (k, v) in fields {
            if let Some(val) = v {
                any = true;
                args.push("-metadata".into());
                args.push(format!("{}={}", k, val.replace(['\r', '\n'], " ")));
            }
        }
        if !any && !use_cover {
            return Ok(());
        }
        if cover_input {
            args.extend(["-metadata:s:v".into(), "title=Album cover".into(), "-metadata:s:v".into(), "comment=Cover (front)".into()]);
        }
        args.extend(["-f".into(), container_muxer(&ext).into(), tmp.to_string_lossy().to_string()]);
        let out = hidden_command(ffmpeg).args(&args).stdin(Stdio::null()).output();
        match out {
            Ok(o) if o.status.success() && tmp.is_file() => {
                let new_dur = probe_duration_ms(ffmpeg, &tmp);
                let dur_bad = old_dur > 0
                    && (new_dur == 0 || new_dur > old_dur.saturating_mul(2).saturating_add(1500) || new_dur.saturating_add(300) < old_dur);
                if dur_bad {
                    let _ = fs::remove_file(&tmp);
                    if is_ogg_vorbis && !ogg_reencode {
                        ogg_reencode = true;
                        continue;
                    }
                    if attempt == 1 && supports_cover {
                        continue;
                    }
                    return Err("Metadata result could not be read back.".into());
                }
                let backup = work_dir.join(format!("meta_bak_{}.{}", stamp, ext));
                if fs::rename(path, &backup).is_err() {
                    let _ = fs::copy(path, &backup).map_err(|e| format!("Cannot prepare metadata update: {}", e))?;
                }
                match fs::rename(&tmp, path).or_else(|_| fs::copy(&tmp, path).map(|_| ()).and_then(|_| fs::remove_file(&tmp))) {
                    Ok(_) => {
                        let _ = fs::remove_file(&backup);
                        return Ok(());
                    }
                    Err(e) => {
                        let _ = fs::rename(&backup, path);
                        let _ = fs::remove_file(&tmp);
                        return Err(format!("Cannot replace file after metadata update: {}", e));
                    }
                }
            }
            _ => {
                let _ = fs::remove_file(&tmp);
                if is_ogg_vorbis && !ogg_reencode {
                    ogg_reencode = true;
                    continue;
                }
                if attempt == 1 && supports_cover {
                    continue;
                }
                let err = out.err().map(|e| e.to_string()).unwrap_or_else(|| "ffmpeg failed".into());
                return Err(format!("Metadata could not be written: {}", err));
            }
        }
    }
}

fn container_muxer(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "mp3" => "mp3",
        "m4a" => "ipod",
        "flac" => "flac",
        "ogg" | "opus" => "ogg",
        "wav" => "wav",
        "wma" | "asf" => "asf",
        _ => "mp3",
    }
}

pub fn decode_pcm(ffmpeg: &Path, path: &Path, rate: u32) -> Result<Arc<Vec<f32>>, String> {
    let out = hidden_command(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(path)
        .args(["-vn", "-f", "f32le", "-ac", "2", "-ar", &rate.to_string(), "-"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("Cannot start bundled FFmpeg: {}", e))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("unsupported or damaged file");
        return Err(format!("File format not supported: {}", line.trim()));
    }
    let data = out.stdout;
    if data.is_empty() || data.len() % 8 != 0 {
        return Err("File contains no readable audio.".into());
    }
    let mut samples = Vec::with_capacity(data.len() / 4);
    for chunk in data.chunks_exact(4) {
        samples.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok(Arc::new(samples))
}

pub fn compute_peaks(ffmpeg: &Path, path: &Path, buckets: usize) -> Result<(Vec<f32>, u64), String> {
    let out = hidden_command(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(path)
        .args(["-vn", "-f", "s16le", "-ac", "1", "-ar", "8000", "-"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("Cannot start bundled FFmpeg: {}", e))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("unsupported file");
        return Err(format!("Cannot read waveform: {}", line.trim()));
    }
    let data = &out.stdout;
    let frames = data.len() / 2;
    if frames == 0 {
        return Err("File contains no readable audio.".into());
    }
    let duration_ms = ((frames as u64) * 1000) / 8000;
    let buckets = buckets.max(64);
    let mut peaks = vec![0f32; buckets];
    for (b, peak) in peaks.iter_mut().enumerate() {
        let start = b * frames / buckets;
        let end = ((b + 1) * frames / buckets).max(start + 1).min(frames);
        let mut maxv: i32 = 0;
        for i in start..end {
            let s = i16::from_le_bytes([data[i * 2], data[i * 2 + 1]]) as i32;
            if s.abs() > maxv {
                maxv = s.abs();
            }
        }
        *peak = (maxv as f32 / 32768.0).clamp(0.0, 1.0);
    }
    Ok((peaks, duration_ms))
}

pub fn codec_output_args(codec: i32, bitrate: u32, quality: u32) -> Result<Vec<String>, String> {
    let br = format!("{}k", bitrate.clamp(24, 320));
    let q = format!("{}", quality.clamp(1, 10));
    let args: Vec<String> = match codec {
        1 => vec!["-c:a".into(), "pcm_s16le".into()],
        2 => vec!["-c:a".into(), "libmp3lame".into(), "-b:a".into(), br],
        3 => vec!["-c:a".into(), "libvorbis".into(), "-q:a".into(), q],
        4 => vec!["-c:a".into(), "wmav2".into(), "-b:a".into(), br],
        5 => vec!["-c:a".into(), "flac".into()],
        6 => vec!["-c:a".into(), "libopus".into(), "-b:a".into(), br],
        7 => vec!["-c:a".into(), "aac".into(), "-b:a".into(), br],
        8 => return Err("Speex encoding is not available in the bundled FFmpeg build. Choose another format.".into()),
        _ => return Err("Unknown codec.".into()),
    };
    Ok(args)
}

pub fn output_channel_count(config: i32) -> u32 {
    if config == 1 { 1 } else { 2 }
}

/// Opus only accepts 8 / 12 / 16 / 24 / 48 kHz. Map any other requested rate to the
/// nearest supported rate so OPUS recordings and conversions never fail.
pub fn opus_rate(rate: u32) -> u32 {
    match rate.clamp(8000, 96000) {
        0..=8999 => 8000,
        9000..=13400 => 12000,
        13401..=18000 => 16000,
        18001..=28000 => 24000,
        _ => 48000,
    }
}

pub fn encode_args(
    codec: i32,
    frequency: u32,
    config: i32,
    bitrate: u32,
    quality: u32,
) -> Result<Vec<String>, String> {
    let channels = output_channel_count(config);
    let rate = if codec == 6 { opus_rate(frequency) } else { frequency.clamp(8000, 96000) };
    // libopus accepts at most 256 kbps per channel; mono 320 kbps would abort with no packets.
    let br = if codec == 6 && channels == 1 { bitrate.min(256) } else { bitrate };
    let mut args = vec!["-ar".to_string(), rate.to_string(), "-ac".to_string(), channels.to_string()];
    args.extend(codec_output_args(codec, br, quality)?);
    Ok(args)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opus_args_map_rates_and_bitrate() {
        let a = encode_args(6, 44100, 1, 128, 7).unwrap();
        assert!(a.windows(2).any(|w| w[0] == "-ar" && w[1] == "48000"));
        assert!(a.windows(2).any(|w| w[0] == "-ac" && w[1] == "1"));
        assert!(a.windows(2).any(|w| w[0] == "-b:a" && w[1] == "128k"));

        let b = encode_args(6, 11025, 1, 320, 7).unwrap();
        assert!(b.windows(2).any(|w| w[0] == "-ar" && w[1] == "12000"));
        assert!(b.windows(2).any(|w| w[0] == "-b:a" && w[1] == "256k"));

        let c = encode_args(6, 22050, 2, 320, 7).unwrap();
        assert!(c.windows(2).any(|w| w[0] == "-ar" && w[1] == "24000"));
        assert!(c.windows(2).any(|w| w[0] == "-ac" && w[1] == "2"));
        assert!(c.windows(2).any(|w| w[0] == "-b:a" && w[1] == "320k"));

        let d = encode_args(2, 32000, 1, 128, 7).unwrap();
        assert!(d.windows(2).any(|w| w[0] == "-ar" && w[1] == "32000"));
        assert!(d.windows(2).any(|w| w[0] == "-c:a" && w[1] == "libmp3lame"));
    }
}

pub fn rubberband_filter(stretch: &StretchParams) -> String {
    let (tempo, pitch, _) = stretch.ratios();
    if stretch.speech {
        format!("rubberband=tempo={:.6}:pitch={:.6}:formant=preserved", tempo, pitch)
    } else {
        format!("rubberband=tempo={:.6}:pitch={:.6}", tempo, pitch)
    }
}

/// Reads the first audio stream sample rate from FFmpeg's banner (fallback 44100).
fn probe_sample_rate(ffmpeg: &Path, path: &Path) -> u32 {
    let text = probe_output(ffmpeg, path);
    for line in text.lines() {
        if !line.contains("Audio:") {
            continue;
        }
        if let Some(pos) = line.find(" Hz") {
            let bytes = line.as_bytes();
            let end = pos;
            let mut start = end;
            while start > 0 && bytes[start - 1].is_ascii_digit() {
                start -= 1;
            }
            if start < end {
                if let Ok(v) = line[start..end].trim().parse::<u32>() {
                    if v >= 1000 {
                        return v;
                    }
                }
            }
        }
    }
    44100
}

/// Splits a tempo factor into atempo stages that stay within the classic [0.5, 2.0] range
/// so the chain works with every FFmpeg build.
fn atempo_stages(mut factor: f64) -> Vec<f64> {
    let mut stages = Vec::new();
    factor = factor.clamp(0.01, 100.0);
    while factor > 2.0 {
        stages.push(2.0);
        factor /= 2.0;
    }
    while factor < 0.5 {
        stages.push(0.5);
        factor /= 0.5;
    }
    stages.push(factor);
    stages
}

/// Time-stretch filter graph for a single audio stream. Desktop builds use Rubber Band;
/// Android builds use the always-available asetrate/atempo/aresample chain.
pub fn stretch_filter(ffmpeg: &Path, src: &str, stretch: &StretchParams) -> String {
    #[cfg(not(target_os = "android"))]
    {
        let _ = (ffmpeg, src);
        rubberband_filter(stretch)
    }
    #[cfg(target_os = "android")]
    {
        let (tempo, pitch, _) = stretch.ratios();
        let sr = probe_sample_rate(ffmpeg, Path::new(src));
        let mut chain = String::new();
        if (pitch - 1.0).abs() > 0.0005 {
            let pitched = ((sr as f64) * pitch).clamp(1000.0, 768000.0).round() as u32;
            chain.push_str(&format!("asetrate={},aresample={}", pitched, sr));
        } else {
            chain.push_str(&format!("aresample={}", sr));
        }
        let k = (tempo / pitch).clamp(0.01, 100.0);
        for stage in atempo_stages(k) {
            chain.push_str(&format!(",atempo={:.6}", stage));
        }
        chain
    }
}

pub fn run_simple(ffmpeg: &Path, args: &[String]) -> Result<(), String> {
    let out = hidden_command(ffmpeg)
        .args(["-hide_banner", "-nostats", "-loglevel", "error", "-y"])
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("Cannot start bundled FFmpeg: {}", e))?;
    if out.status.success() {
        return Ok(());
    }
    let err = String::from_utf8_lossy(&out.stderr);
    let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("FFmpeg failed");
    Err(friendly_error(line.trim()))
}

pub fn friendly_error(line: &str) -> String {
    let lower = line.to_lowercase();
    if lower.contains("no space left") {
        "No space left on device.".to_string()
    } else if lower.contains("permission denied") || lower.contains("access is denied") {
        "The destination folder is not writable.".to_string()
    } else if lower.contains("no such file") {
        "A source file could not be found.".to_string()
    } else if lower.contains("invalid data") || lower.contains("moov atom") || lower.contains("could not find codec") {
        "File format not supported or file is damaged.".to_string()
    } else {
        format!("FFmpeg: {}", line)
    }
}

pub fn run_with_progress(
    ffmpeg: &Path,
    args: &[String],
    total_ms: u64,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(f64),
) -> Result<(), String> {
    let mut child = hidden_command(ffmpeg)
        .args(["-hide_banner", "-nostats", "-loglevel", "error", "-progress", "pipe:1", "-y"])
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Cannot start bundled FFmpeg: {}", e))?;
    let stderr_pipe = child.stderr.take();
    let stderr_thread = thread::spawn(move || {
        let mut buf = String::new();
        if let Some(mut s) = stderr_pipe {
            let _ = s.read_to_string(&mut buf);
        }
        buf
    });
    let mut cancelled = false;
    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if cancel.load(Ordering::Relaxed) {
                cancelled = true;
                let _ = child.kill();
                break;
            }
            let line = line.trim();
            if let Some(v) = line.strip_prefix("out_time_us=").or_else(|| line.strip_prefix("out_time_ms=")) {
                if let Ok(us) = v.parse::<i64>() {
                    if total_ms > 0 && us > 0 {
                        let p = ((us as f64 / 1000.0) / total_ms as f64).clamp(0.0, 0.995);
                        on_progress(p);
                    }
                }
            } else if line == "progress=end" {
                on_progress(1.0);
            }
        }
    }
    let status = child.wait();
    let stderr = stderr_thread.join().unwrap_or_default();
    if cancelled || cancel.load(Ordering::Relaxed) {
        return Err("Operation cancelled.".into());
    }
    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(_) => {
            let line = stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("FFmpeg failed");
            Err(friendly_error(line.trim()))
        }
        Err(e) => Err(format!("FFmpeg process error: {}", e)),
    }
}

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, Sample, SampleFormat, SizedSample, StreamConfig};
use std::collections::VecDeque;
use std::fs::{File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

pub const PLAY_RATE: u32 = 44100;

// ---------------------------------------------------------------------------
// Playback engine
// ---------------------------------------------------------------------------

pub struct PlaybackShared {
    pub orig_pcm: Arc<Vec<f32>>,
    pub pcm: Arc<Vec<f32>>,
    pub source_rate: u32,
    pub total_frames: usize,
    pub pos: f64,
    pub playing: bool,
    pub volume: f32,
    pub sel_start_ms: u64,
    pub sel_end_ms: u64,
    pub loop_sel: bool,
    pub invert: bool,
    pub backing: bool,
    pub ratio: f64,
    pub timeline_ms: u64,
    pub source_duration_ms: u64,
    pub path: Option<String>,
    pub device_rate: u32,
    pub device_channels: u16,
}

impl Default for PlaybackShared {
    fn default() -> Self {
        Self {
            orig_pcm: Arc::new(Vec::new()),
            pcm: Arc::new(Vec::new()),
            source_rate: PLAY_RATE,
            total_frames: 0,
            pos: 0.0,
            playing: false,
            volume: 1.0,
            sel_start_ms: 0,
            sel_end_ms: 0,
            loop_sel: false,
            invert: false,
            backing: false,
            ratio: 1.0,
            timeline_ms: 0,
            source_duration_ms: 0,
            path: None,
            device_rate: 48000,
            device_channels: 2,
        }
    }
}

#[derive(Debug, Clone)]
pub struct PlaybackSnapshot {
    pub playing: bool,
    pub source_position_ms: u64,
    pub timeline_ms: u64,
    pub duration_ms: u64,
    pub ratio: f64,
    pub loaded: bool,
    pub path: Option<String>,
    pub backing: bool,
    pub loop_sel: bool,
    pub invert: bool,
    pub sel_start_ms: u64,
    pub sel_end_ms: u64,
}

pub struct PlaybackEngine {
    shared: Arc<Mutex<PlaybackShared>>,
    stream: Mutex<Option<cpal::Stream>>,
    pub output_device: Mutex<String>,
}

impl PlaybackEngine {
    pub fn new() -> Self {
        Self { shared: Arc::new(Mutex::new(PlaybackShared::default())), stream: Mutex::new(None), output_device: Mutex::new(String::new()) }
    }

    fn shared(&self) -> Arc<Mutex<PlaybackShared>> {
        self.shared.clone()
    }

    pub fn load(&self, pcm: Arc<Vec<f32>>, path: &str, duration_ms: u64, volume: f32) {
        let mut s = self.shared.lock().unwrap();
        s.orig_pcm = pcm.clone();
        s.pcm = pcm;
        s.source_rate = PLAY_RATE;
        s.total_frames = s.pcm.len() / 2;
        s.pos = 0.0;
        s.playing = false;
        s.volume = volume.clamp(0.0, 2.0);
        s.sel_start_ms = 0;
        s.sel_end_ms = duration_ms;
        s.loop_sel = false;
        s.invert = false;
        s.backing = false;
        s.ratio = 1.0;
        s.timeline_ms = duration_ms;
        s.source_duration_ms = duration_ms;
        s.path = Some(path.to_string());
    }

    pub fn unload(&self) {
        let mut s = self.shared.lock().unwrap();
        s.playing = false;
        s.orig_pcm = Arc::new(Vec::new());
        s.pcm = Arc::new(Vec::new());
        s.total_frames = 0;
        s.pos = 0.0;
        s.timeline_ms = 0;
        s.duration_ms_reset();
        s.path = None;
        s.backing = false;
    }

    pub fn set_stretched(&self, pcm: Option<Arc<Vec<f32>>>, timeline_ms: u64) {
        let mut s = self.shared.lock().unwrap();
        if s.total_frames == 0 && s.orig_pcm.is_empty() {
            return;
        }
        let old_ratio = s.ratio.max(0.0001);
        let src_rate = s.source_rate as f64;
        let old_pos_ms = (s.pos / old_ratio) / src_rate * 1000.0;
        match pcm {
            Some(p) => {
                s.total_frames = p.len() / 2;
                s.pcm = p;
            }
            None => {
                s.pcm = s.orig_pcm.clone();
                s.total_frames = s.pcm.len() / 2;
            }
        }
        let new_timeline_ms = if timeline_ms == 0 {
            ((s.total_frames as f64 / src_rate) * 1000.0).round() as u64
        } else {
            timeline_ms
        };
        s.timeline_ms = new_timeline_ms;
        s.ratio = if s.source_duration_ms > 0 { new_timeline_ms as f64 / s.source_duration_ms as f64 } else { 1.0 };
        let new_pos_ms = old_pos_ms.clamp(0.0, s.source_duration_ms as f64);
        s.pos = ((new_pos_ms / 1000.0) * s.ratio * src_rate).clamp(0.0, s.total_frames.saturating_sub(1) as f64);
        if s.playing && s.total_frames == 0 {
            s.playing = false;
        }
    }

    pub fn load_backing(&self, pcm: Arc<Vec<f32>>, path: &str, duration_ms: u64, volume: f32) {
        self.load(pcm, path, duration_ms, volume);
        let mut s = self.shared.lock().unwrap();
        s.loop_sel = true;
        s.invert = false;
        s.sel_start_ms = 0;
        s.sel_end_ms = s.source_duration_ms;
        s.backing = true;
    }

    pub fn play(&self) -> Result<(), String> {
        self.ensure_stream()?;
        let mut s = self.shared.lock().unwrap();
        if s.total_frames == 0 {
            return Err("No audio loaded.".into());
        }
        if s.pos >= s.total_frames as f64 {
            s.pos = 0.0;
        }
        s.playing = true;
        Ok(())
    }

    pub fn pause(&self) {
        self.shared.lock().unwrap().playing = false;
    }

    pub fn stop(&self) {
        let mut s = self.shared.lock().unwrap();
        s.playing = false;
        s.pos = 0.0;
    }

    pub fn seek_source_ms(&self, ms: u64) {
        let mut s = self.shared.lock().unwrap();
        if s.total_frames == 0 {
            return;
        }
        let ms = ms.min(s.source_duration_ms);
        let timeline_sec = (ms as f64 / 1000.0) * s.ratio;
        let pos = timeline_sec * s.source_rate as f64;
        s.pos = pos.clamp(0.0, s.total_frames.saturating_sub(1) as f64);
    }

    pub fn set_selection_ms(&self, start_ms: u64, end_ms: u64) {
        let mut s = self.shared.lock().unwrap();
        let dur = s.source_duration_ms;
        let a = start_ms.min(dur);
        let b = end_ms.min(dur).max(a);
        s.sel_start_ms = a;
        s.sel_end_ms = b;
    }

    pub fn set_loop(&self, loop_sel: bool, invert: bool) {
        let mut s = self.shared.lock().unwrap();
        s.loop_sel = loop_sel;
        s.invert = invert;
    }

    pub fn set_volume(&self, volume: f32) {
        self.shared.lock().unwrap().volume = volume.clamp(0.0, 1.0);
    }

    pub fn snapshot(&self) -> PlaybackSnapshot {
        let s = self.shared.lock().unwrap();
        let loaded = s.total_frames > 0;
        let ratio = s.ratio.max(0.0001);
        let timeline_pos_ms = (s.pos / s.source_rate as f64) * 1000.0;
        let source_pos = if s.playing { timeline_pos_ms / ratio } else if s.backing { 0.0 } else { timeline_pos_ms / ratio };
        PlaybackSnapshot {
            playing: s.playing && !s.backing,
            source_position_ms: source_pos.clamp(0.0, s.source_duration_ms as f64) as u64,
            timeline_ms: s.timeline_ms,
            duration_ms: s.source_duration_ms,
            ratio,
            loaded,
            path: s.path.clone(),
            backing: s.backing && s.playing,
            loop_sel: s.loop_sel,
            invert: s.invert,
            sel_start_ms: s.sel_start_ms,
            sel_end_ms: s.sel_end_ms,
        }
    }

    pub fn is_playing_any(&self) -> bool {
        self.shared.lock().unwrap().playing
    }

    pub fn ensure_stream(&self) -> Result<(), String> {
        let mut slot = self.stream.lock().unwrap();
        if slot.is_some() {
            return Ok(());
        }
        let host = cpal::default_host();
        let device = host.default_output_device().ok_or_else(|| "No audio output device found.".to_string())?;
        let name = device.name().unwrap_or_else(|_| "Audio output".into());
        let supported = device.default_output_config().map_err(|e| format!("No audio output configuration: {}", e))?;
        let format = supported.sample_format();
        let config: StreamConfig = supported.config();
        {
            let mut s = self.shared.lock().unwrap();
            s.device_rate = config.sample_rate.0;
            s.device_channels = config.channels;
        }
        let shared_cb = self.shared();
        let err_fn = |err| eprintln!("[recpro] output stream error: {}", err);
        let stream = match format {
            SampleFormat::F32 => device.build_output_stream(&config, move |data: &mut [f32], _| write_output::<f32>(data, &shared_cb), err_fn, None),
            SampleFormat::I16 => device.build_output_stream(&config, move |data: &mut [i16], _| write_output::<i16>(data, &shared_cb), err_fn, None),
            SampleFormat::U16 => device.build_output_stream(&config, move |data: &mut [u16], _| write_output::<u16>(data, &shared_cb), err_fn, None),
            SampleFormat::I32 => device.build_output_stream(&config, move |data: &mut [i32], _| write_output::<i32>(data, &shared_cb), err_fn, None),
            SampleFormat::F64 => device.build_output_stream(&config, move |data: &mut [f64], _| write_output::<f64>(data, &shared_cb), err_fn, None),
            other => return Err(format!("Unsupported output sample format: {}", other)),
        }
        .map_err(|e| format!("Cannot open audio output: {}", e))?;
        stream.play().map_err(|e| format!("Cannot start audio output: {}", e))?;
        *slot = Some(stream);
        *self.output_device.lock().unwrap() = name;
        Ok(())
    }
}

impl PlaybackShared {
    fn duration_ms_reset(&mut self) {
        self.source_duration_ms = 0;
        self.timeline_ms = 0;
        self.ratio = 1.0;
    }
}

fn write_output<T>(data: &mut [T], shared: &Arc<Mutex<PlaybackShared>>)
where
    T: SizedSample + FromSample<f32>,
{
    let channels = {
        let s = shared.lock().unwrap();
        s.device_channels.max(1) as usize
    };
    let mut s = shared.lock().unwrap();
    let dev_rate = s.device_rate.max(1) as f64;
    let src_rate = s.source_rate.max(1) as f64;
    let step = src_rate / dev_rate;
    let total = s.total_frames;
    let total_sec = total as f64 / src_rate;
    for frame in data.chunks_mut(channels) {
        let mut l = 0.0f32;
        let mut r = 0.0f32;
        if s.playing && total > 0 {
            if s.loop_sel {
                if let Some(np) = loop_position(&s, total_sec) {
                    s.pos = np;
                } else {
                    s.playing = false;
                }
            }
            if s.playing {
                if s.pos >= total as f64 {
                    s.playing = false;
                } else {
                    let idx = s.pos.floor() as usize;
                    let frac = (s.pos - idx as f64) as f32;
                    let pcm = &s.pcm;
                    let (mut l0, mut r0) = (pcm[idx * 2], pcm[idx * 2 + 1]);
                    if idx + 1 < total {
                        l0 += (pcm[(idx + 1) * 2] - l0) * frac;
                        r0 += (pcm[(idx + 1) * 2 + 1] - r0) * frac;
                    }
                    let gain = s.volume;
                    l = (l0 * gain).clamp(-1.0, 1.0);
                    r = (r0 * gain).clamp(-1.0, 1.0);
                    s.pos += step;
                    if !s.loop_sel && s.pos >= total as f64 {
                        s.playing = false;
                    }
                }
            }
        }
        let out: [f32; 2] = if channels == 1 { [(l + r) * 0.5, (l + r) * 0.5] } else { [l, r] };
        for (i, ch) in frame.iter_mut().enumerate() {
            *ch = T::from_sample(out[i.min(1)]);
        }
    }
}

/// Returns Some(new position frames) to continue, None to finish.
fn loop_position(s: &PlaybackShared, total_sec: f64) -> Option<f64> {
    let duration_sec = s.source_duration_ms as f64 / 1000.0;
    let ratio = s.ratio.max(0.0001);
    let mut start = (s.sel_start_ms as f64 / 1000.0 * ratio).clamp(0.0, total_sec);
    let mut end = (s.sel_end_ms as f64 / 1000.0 * ratio).clamp(0.0, total_sec);
    if end - start < 0.005 || (start <= 1e-6 && end >= total_sec - 1e-6) {
        start = 0.0;
        end = total_sec;
    }
    let _ = duration_sec;
    let mut pos = s.pos;
    if s.invert {
        // Play everything outside the selection. If the whole file is selected, there is nothing to play.
        if start <= 1e-6 && end >= total_sec - 1e-6 {
            return None;
        }
        if pos >= start && pos < end {
            pos = end;
        }
        if pos >= total_sec - 1e-9 {
            if start <= 1e-6 {
                return None;
            }
            pos = 0.0;
        }
        if pos >= start && pos < end {
            pos = end;
            if pos >= total_sec - 1e-9 {
                return None;
            }
        }
    } else {
        if pos >= end - 1e-9 || pos < start - 1e-9 {
            pos = start;
        }
        if pos >= total_sec - 1e-9 {
            pos = start;
            if pos >= total_sec - 1e-9 {
                return None;
            }
        }
    }
    Some(pos.max(0.0).min(total_sec))
}

// ---------------------------------------------------------------------------
// Recorder
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct RecordConfig {
    pub temp_wav: PathBuf,
    pub requested_rate: u32,
    pub requested_config: i32, // 1 mono, 2 stereo, 0 mono x2
    pub gain_db: f32,
    pub agc: bool,
    pub ns: bool,
    pub aec: bool,
    pub skip_silence: bool,
    pub skip_threshold_db: f32,
    pub skip_before_ms: u64,
    pub skip_after_ms: u64,
}

#[derive(Debug, Clone)]
pub struct RecordedFile {
    pub temp_wav: PathBuf,
    pub duration_ms: u64,
    pub actual_rate: u32,
    pub actual_channels: u16,
}

pub struct LiveRecorder {
    pub active: AtomicBool,
    pub paused: AtomicBool,
    pub peak_bits: AtomicU32,
    pub rms_bits: AtomicU32,
    pub elapsed_ms: AtomicU64,
    pub peaks: Mutex<Vec<f32>>,
    /// Incremented whenever the peak list is merged or truncated so incremental
    /// consumers can detect that they must reload the whole list.
    pub peaks_gen: AtomicU64,
    pub input_device: Mutex<String>,
    pub error: Mutex<Option<String>>,
}

impl LiveRecorder {
    pub fn new() -> Self {
        Self {
            active: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            peak_bits: AtomicU32::new(0f32.to_bits()),
            rms_bits: AtomicU32::new(0f32.to_bits()),
            elapsed_ms: AtomicU64::new(0),
            peaks: Mutex::new(Vec::new()),
            peaks_gen: AtomicU64::new(0),
            input_device: Mutex::new(String::new()),
            error: Mutex::new(None),
        }
    }
    pub fn peak_db(&self) -> f32 {
        f32::from_bits(self.peak_bits.load(Ordering::Relaxed))
    }
    pub fn rms_db(&self) -> f32 {
        f32::from_bits(self.rms_bits.load(Ordering::Relaxed))
    }
    pub fn reset(&self) {
        self.active.store(false, Ordering::SeqCst);
        self.paused.store(false, Ordering::SeqCst);
        self.peak_bits.store((-120.0f32).to_bits(), Ordering::Relaxed);
        self.rms_bits.store((-120.0f32).to_bits(), Ordering::Relaxed);
        self.elapsed_ms.store(0, Ordering::Relaxed);
        self.peaks.lock().unwrap().clear();
        self.peaks_gen.store(0, Ordering::Relaxed);
        *self.error.lock().unwrap() = None;
    }
}

struct CaptureState {
    in_channels: usize,
    storage_channels: usize, // 1 or 2
    in_rate: u32,
    gain: f32,
    agc: bool,
    ns: bool,
    aec: bool,
    agc_gain: f32,
    hp_l_y: f32,
    hp_l_x: f32,
    hp_r_y: f32,
    hp_r_x: f32,
    tx: Sender<Vec<f32>>,
    live: Arc<LiveRecorder>,
    paused: Arc<AtomicBool>,
}

impl CaptureState {
    fn process<T: Sample>(&mut self, data: &[T])
    where
        f32: FromSample<T>,
    {
        if self.paused.load(Ordering::Relaxed) {
            return;
        }
        let frames = data.len() / self.in_channels.max(1);
        if frames == 0 {
            return;
        }
        let mut out: Vec<f32> = Vec::with_capacity(frames * self.storage_channels);
        let hp_coef = (-2.0 * std::f32::consts::PI * 110.0 / self.in_rate.max(1) as f32).exp();
        let use_hp = self.aec || self.ns;
        let mut block_peak = 0f32;
        for f in 0..frames {
            let base = f * self.in_channels;
            let (mut l, mut r);
            if self.in_channels == 1 {
                let v = f32::from_sample(data[base]);
                l = v;
                r = v;
            } else {
                l = f32::from_sample(data[base]);
                r = f32::from_sample(data[base + 1]);
            }
            if use_hp {
                // One-pole DC/rumble high-pass (software echo/noise conditioning).
                let yl = l - self.hp_l_x + hp_coef * self.hp_l_y;
                self.hp_l_x = l;
                self.hp_l_y = yl;
                let yr = r - self.hp_r_x + hp_coef * self.hp_r_y;
                self.hp_r_x = r;
                self.hp_r_y = yr;
                l = yl;
                r = yr;
            }
            if self.storage_channels == 1 {
                let m = (l + r) * 0.5;
                out.push(m);
                if m.abs() > block_peak {
                    block_peak = m.abs();
                }
            } else {
                out.push(l);
                out.push(r);
                let m = l.abs().max(r.abs());
                if m > block_peak {
                    block_peak = m;
                }
            }
        }
        if self.agc {
            if block_peak > 0.00002 {
                let desired = (0.22 / block_peak).clamp(0.25, 8.0);
                if desired < self.agc_gain {
                    self.agc_gain = self.agc_gain * 0.6 + desired * 0.4;
                } else {
                    self.agc_gain = self.agc_gain * 0.985 + desired * 0.015;
                }
            }
        } else {
            self.agc_gain = 1.0;
        }
        let ns_scale = if self.ns && block_peak < 0.004 { 0.3 } else { 1.0 };
        let factor = self.gain * self.agc_gain * ns_scale;
        let mut peak = 0f32;
        let mut sum_sq = 0f64;
        let mut count = 0usize;
        for v in out.iter_mut() {
            *v = (*v * factor).clamp(-1.0, 1.0);
            peak = peak.max(v.abs());
            if self.storage_channels == 1 {
                sum_sq += (*v as f64) * (*v as f64);
                count += 1;
            }
        }
        if self.storage_channels == 2 {
            for pair in out.chunks_exact(2) {
                let m = (pair[0] + pair[1]) * 0.5;
                sum_sq += (m as f64) * (m as f64);
                count += 1;
            }
        }
        let peak_db = if peak > 0.000001 { 20.0 * peak.log10() } else { -120.0 };
        let rms = if count > 0 { (sum_sq / count as f64).sqrt() as f32 } else { 0.0 };
        let rms_db = if rms > 0.000001 { 20.0 * rms.log10() } else { -120.0 };
        self.live.peak_bits.store(peak_db.clamp(-120.0, 0.0).to_bits(), Ordering::Relaxed);
        self.live.rms_bits.store(rms_db.clamp(-120.0, 0.0).to_bits(), Ordering::Relaxed);
        let _ = self.tx.send(out);
    }
}

fn write_wav_header(file: &mut File, rate: u32, channels: u16, data_len: u32) -> std::io::Result<()> {
    let byte_rate = rate * channels as u32 * 2;
    let block_align = channels * 2;
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&(36u32.saturating_add(data_len)).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes());
    h.extend_from_slice(&channels.to_le_bytes());
    h.extend_from_slice(&rate.to_le_bytes());
    h.extend_from_slice(&byte_rate.to_le_bytes());
    h.extend_from_slice(&block_align.to_le_bytes());
    h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data_len.to_le_bytes());
    file.seek(SeekFrom::Start(0))?;
    file.write_all(&h)
}

struct SkipState {
    threshold: f32,
    before_frames: usize,
    after_frames: usize,
    storage_channels: usize,
    pre: VecDeque<(Vec<i16>, usize)>,
    pre_frames: usize,
    after_left: usize,
}

impl SkipState {
    fn new(cfg: &RecordConfig, rate: u32, storage_channels: usize) -> Self {
        Self {
            threshold: 10f32.powf(cfg.skip_threshold_db / 20.0),
            before_frames: (rate as u64 * cfg.skip_before_ms / 1000) as usize,
            after_frames: (rate as u64 * cfg.skip_after_ms / 1000) as usize,
            storage_channels,
            pre: VecDeque::new(),
            pre_frames: 0,
            after_left: 0,
        }
    }
    /// Returns frames that should be written (as i16 samples).
    fn process(&mut self, samples: &[f32]) -> Vec<i16> {
        let ch = self.storage_channels.max(1);
        let frames = samples.len() / ch;
        if frames == 0 {
            return Vec::new();
        }
        let mut chunk = Vec::with_capacity(samples.len());
        let mut peak = 0f32;
        for v in samples {
            peak = peak.max(v.abs());
            chunk.push((v.clamp(-1.0, 1.0) * 32767.0) as i16);
        }
        let mut out: Vec<i16> = Vec::new();
        if peak > self.threshold {
            while let Some((old, fr)) = self.pre.pop_front() {
                out.extend_from_slice(&old);
                let _ = fr;
            }
            self.pre_frames = 0;
            out.extend_from_slice(&chunk);
            self.after_left = self.after_frames;
        } else if self.after_left > 0 {
            out.extend_from_slice(&chunk);
            self.after_left = self.after_left.saturating_sub(frames);
        } else if self.before_frames > 0 {
            self.pre.push_back((chunk, frames));
            self.pre_frames += frames;
            while self.pre_frames > self.before_frames {
                if let Some((_, fr)) = self.pre.pop_front() {
                    self.pre_frames = self.pre_frames.saturating_sub(fr);
                } else {
                    break;
                }
            }
        }
        out
    }
}

/// Control messages for a running recorder (sent while the input is paused).
pub enum RecCmd {
    /// Truncate the temporary WAV (and the live peak list) to `frames` recorded frames,
    /// so that resuming continues writing from that position (overwrite recording).
    Overwrite { frames: u64, reply: mpsc::Sender<Result<(u64, u64), String>> },
}

fn recorder_thread(
    mut file: File,
    rate: u32,
    channels: u16,
    rx: Receiver<Vec<f32>>,
    cmd_rx: Receiver<RecCmd>,
    stop: Arc<AtomicBool>,
    cfg: RecordConfig,
    live: Arc<LiveRecorder>,
) -> Result<RecordedFile, String> {
    let storage_channels = channels as usize;
    let _ = write_wav_header(&mut file, rate, channels, 0);
    let mut data_bytes: u64 = 0;
    let mut frames_written: u64 = 0;
    let mut skip = if cfg.skip_silence { Some(SkipState::new(&cfg, rate, storage_channels)) } else { None };

    let write_samples = |file: &mut File, data: &[i16], live: &Arc<LiveRecorder>, data_bytes: &mut u64, frames_written: &mut u64| -> Result<(), String> {
        if data.is_empty() {
            return Ok(());
        }
        let mut bytes = Vec::with_capacity(data.len() * 2);
        for s in data {
            bytes.extend_from_slice(&s.to_le_bytes());
        }
        file.write_all(&bytes).map_err(|e| format!("Cannot write recording: {}", e))?;
        *data_bytes += bytes.len() as u64;
        *frames_written += (data.len() / storage_channels.max(1)) as u64;
        // Live waveform peaks (linear 0..1).
        let frames = data.len() / storage_channels.max(1);
        let mut peak = 0f32;
        for chunk in data.chunks_exact(storage_channels.max(1)) {
            let mut m = 0f32;
            for &v in chunk {
                m = m.max((v as f32 / 32768.0).abs());
            }
            peak = peak.max(m);
        }
        let _ = frames;
        {
            let mut peaks = live.peaks.lock().unwrap();
            peaks.push(peak.clamp(0.0, 1.0));
            if peaks.len() >= 4096 {
                let mut merged = Vec::with_capacity(peaks.len() / 2);
                let mut it = peaks.iter();
                while let (Some(a), Some(b)) = (it.next(), it.next()) {
                    merged.push(a.max(*b));
                }
                *peaks = merged;
                live.peaks_gen.fetch_add(1, Ordering::SeqCst);
            }
        }
        live.elapsed_ms.store(*frames_written * 1000 / rate.max(1) as u64, Ordering::Relaxed);
        Ok(())
    };

    // Converts one captured block and appends it to the temp WAV.
    let mut write_chunk = |chunk: Vec<f32>,
                           skip: &mut Option<SkipState>,
                           file: &mut File,
                           data_bytes: &mut u64,
                           frames_written: &mut u64|
     -> Result<(), String> {
        if let Some(sk) = skip.as_mut() {
            let out = sk.process(&chunk);
            write_samples(file, &out, &live, data_bytes, frames_written)
        } else {
            let out: Vec<i16> = chunk.iter().map(|v| (v.clamp(-1.0, 1.0) * 32767.0) as i16).collect();
            write_samples(file, &out, &live, data_bytes, frames_written)
        }
    };

    loop {
        // Control commands arrive while paused (overwrite point chosen on the paused waveform).
        while let Ok(cmd) = cmd_rx.try_recv() {
            match cmd {
                RecCmd::Overwrite { frames, reply } => {
                    // First persist any blocks that were captured before the pause flag was set.
                    while let Ok(chunk) = rx.try_recv() {
                        if let Err(e) = write_chunk(chunk, &mut skip, &mut file, &mut data_bytes, &mut frames_written) {
                            let _ = reply.send(Err(e));
                            continue;
                        }
                    }
                    let result: Result<(u64, u64), String> = (|| {
                        let target = frames.min(frames_written);
                        if target >= frames_written {
                            let ms = frames_written * 1000 / rate.max(1) as u64;
                            return Ok((frames_written, ms));
                        }
                        let old_frames = frames_written;
                        let ch = storage_channels.max(1) as u64;
                        let new_bytes = target * ch * 2;
                        let cut_pos = 44u64 + new_bytes;
                        file.set_len(cut_pos).map_err(|e| format!("Cannot trim recording: {}", e))?;
                        file.seek(SeekFrom::Start(cut_pos)).map_err(|e| format!("Cannot seek recording: {}", e))?;
                        data_bytes = new_bytes;
                        frames_written = target;
                        let new_ms = target * 1000 / rate.max(1) as u64;
                        {
                            let mut peaks = live.peaks.lock().unwrap();
                            if old_frames > 0 && !peaks.is_empty() {
                                let keep = ((peaks.len() as f64) * (target as f64 / old_frames as f64)).ceil() as usize;
                                let keep = keep.min(peaks.len());
                                peaks.truncate(keep);
                            }
                            live.peaks_gen.fetch_add(1, Ordering::SeqCst);
                        }
                        live.elapsed_ms.store(new_ms, Ordering::Relaxed);
                        if cfg.skip_silence {
                            skip = Some(SkipState::new(&cfg, rate, storage_channels));
                        }
                        Ok((target, new_ms))
                    })();
                    let _ = reply.send(result);
                }
            }
        }

        let stopping = stop.load(Ordering::Relaxed);
        match rx.recv_timeout(Duration::from_millis(20)) {
            Ok(chunk) => write_chunk(chunk, &mut skip, &mut file, &mut data_bytes, &mut frames_written)?,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
        // Drain everything that is queued.
        while let Ok(chunk) = rx.try_recv() {
            write_chunk(chunk, &mut skip, &mut file, &mut data_bytes, &mut frames_written)?;
        }
        if stopping {
            // Give the audio callback a moment to push its final block, then drain once more.
            thread::sleep(Duration::from_millis(35));
            while let Ok(chunk) = rx.try_recv() {
                write_chunk(chunk, &mut skip, &mut file, &mut data_bytes, &mut frames_written)?;
            }
            break;
        }
    }
    let data_len = u32::try_from(data_bytes).unwrap_or(u32::MAX);
    write_wav_header(&mut file, rate, channels, data_len).map_err(|e| format!("Cannot finalize recording: {}", e))?;
    file.flush().map_err(|e| format!("Cannot finalize recording: {}", e))?;
    drop(file);
    let duration_ms = frames_written * 1000 / rate.max(1) as u64;
    live.elapsed_ms.store(duration_ms, Ordering::Relaxed);
    live.active.store(false, Ordering::SeqCst);
    if duration_ms == 0 {
        return Err("Recording was empty. Nothing was saved.".into());
    }
    Ok(RecordedFile { temp_wav: cfg.temp_wav.clone(), duration_ms, actual_rate: rate, actual_channels: channels })
}

pub struct RecordingHandle {
    pub stop_flag: Arc<AtomicBool>,
    pub pause_flag: Arc<AtomicBool>,
    pub stream: Option<cpal::Stream>,
    pub thread: Option<JoinHandle<Result<RecordedFile, String>>>,
    pub cfg: RecordConfig,
    pub live: Arc<LiveRecorder>,
    pub actual_rate: u32,
    pub actual_channels: u16,
    pub input_device: String,
    pub cmd_tx: mpsc::Sender<RecCmd>,
}

impl RecordingHandle {
    pub fn start(cfg: RecordConfig, live: Arc<LiveRecorder>, preferred_input: Option<String>) -> Result<Self, String> {
        live.reset();
        let host = cpal::default_host();
        let want = preferred_input.unwrap_or_default();
        let mut chosen: Option<cpal::Device> = None;
        if !want.trim().is_empty() {
            if let Ok(devices) = host.input_devices() {
                for d in devices {
                    if d.name().map(|n| n == want).unwrap_or(false) {
                        chosen = Some(d);
                        break;
                    }
                }
            }
        }
        let device = match chosen.or_else(|| host.default_input_device()) {
            Some(d) => d,
            None => return Err("No microphone or audio input device found.".to_string()),
        };
        let device_name = device.name().unwrap_or_else(|_| "Microphone".into());
        let supported = device.default_input_config().map_err(|e| format!("Microphone is not available: {}", e))?;
        let format = supported.sample_format();
        let in_rate = supported.sample_rate().0;
        let in_channels = supported.channels();
        let config: StreamConfig = supported.config();
        let storage_channels: usize = if cfg.requested_config == 2 { 2 } else { 1 };
        if let Some(parent) = cfg.temp_wav.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let file = OpenOptions::new().create(true).read(true).write(true).truncate(true).open(&cfg.temp_wav).map_err(|e| format!("Cannot create recording file: {}", e))?;
        let (tx, rx) = mpsc::channel::<Vec<f32>>();
        let (cmd_tx, cmd_rx) = mpsc::channel::<RecCmd>();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let pause_flag = Arc::new(AtomicBool::new(false));
        let live_thread = live.clone();
        let stop_thread = stop_flag.clone();
        let cfg_thread = cfg.clone();
        let thread = thread::spawn(move || recorder_thread(file, in_rate, storage_channels as u16, rx, cmd_rx, stop_thread, cfg_thread, live_thread));
        let capture = CaptureState {
            in_channels: in_channels as usize,
            storage_channels,
            in_rate,
            gain: 10f32.powf(cfg.gain_db.clamp(-24.0, 24.0) / 20.0),
            agc: cfg.agc,
            ns: cfg.ns,
            aec: cfg.aec,
            agc_gain: 1.0,
            hp_l_y: 0.0,
            hp_l_x: 0.0,
            hp_r_y: 0.0,
            hp_r_x: 0.0,
            tx,
            live: live.clone(),
            paused: pause_flag.clone(),
        };
        let capture = Arc::new(Mutex::new(capture));
        let err_fn = |err| eprintln!("[recpro] input stream error: {}", err);
        let build = |state: Arc<Mutex<CaptureState>>| -> Result<cpal::Stream, cpal::BuildStreamError> {
            macro_rules! build_in {
                ($ty:ty) => {{
                    let st = state.clone();
                    device.build_input_stream(
                        &config,
                        move |data: &[$ty], _: &cpal::InputCallbackInfo| {
                            if let Ok(mut guard) = st.try_lock() {
                                guard.process::<$ty>(data);
                            }
                        },
                        err_fn,
                        None,
                    )
                }};
            }
            match format {
                SampleFormat::F32 => build_in!(f32),
                SampleFormat::I16 => build_in!(i16),
                SampleFormat::U16 => build_in!(u16),
                SampleFormat::I32 => build_in!(i32),
                SampleFormat::F64 => build_in!(f64),
                _ => Err(cpal::BuildStreamError::StreamConfigNotSupported),
            }
        };
        let stream = match build(capture) {
            Ok(s) => s,
            Err(e) => {
                stop_flag.store(true, Ordering::SeqCst);
                let _ = thread.join();
                let _ = std::fs::remove_file(&cfg.temp_wav);
                return Err(format!("Recorder initialisation failed: {}", e));
            }
        };
        if let Err(e) = stream.play() {
            stop_flag.store(true, Ordering::SeqCst);
            drop(stream);
            let _ = thread.join();
            let _ = std::fs::remove_file(&cfg.temp_wav);
            return Err(format!("Recorder initialisation failed: {}", e));
        }
        live.active.store(true, Ordering::SeqCst);
        *live.input_device.lock().unwrap() = device_name.clone();
        Ok(Self {
            stop_flag,
            pause_flag,
            stream: Some(stream),
            thread: Some(thread),
            cfg,
            live,
            actual_rate: in_rate,
            actual_channels: storage_channels as u16,
            input_device: device_name,
            cmd_tx,
        })
    }

    /// Truncates the paused recording to `position_ms` so a later resume overwrites from there.
    /// Returns `(frames, elapsed_ms)` after the truncation.
    pub fn overwrite(&self, position_ms: u64) -> Result<(u64, u64), String> {
        if !self.pause_flag.load(Ordering::SeqCst) {
            return Err("Pause the recording before choosing an overwrite point.".into());
        }
        let frames = position_ms.saturating_mul(self.actual_rate as u64) / 1000;
        let (reply, reply_rx) = mpsc::channel();
        self.cmd_tx
            .send(RecCmd::Overwrite { frames, reply })
            .map_err(|_| "The recorder is no longer running.".to_string())?;
        reply_rx
            .recv_timeout(Duration::from_secs(4))
            .map_err(|_| "The recorder did not answer the overwrite request.".to_string())?
    }

    pub fn set_paused(&self, paused: bool) {
        self.pause_flag.store(paused, Ordering::SeqCst);
        self.live.paused.store(paused, Ordering::SeqCst);
        if let Some(stream) = &self.stream {
            if paused {
                let _ = stream.pause();
            } else {
                let _ = stream.play();
            }
        }
    }

    pub fn stop(&mut self) -> Result<RecordedFile, String> {
        // Drop the input stream first so no new audio is pushed.
        self.stream.take();
        self.stop_flag.store(true, Ordering::SeqCst);
        let join = self.thread.take();
        let result = match join {
            Some(h) => match h.join() {
                Ok(r) => r,
                Err(_) => Err("Recorder thread stopped unexpectedly.".into()),
            },
            None => Err("Recorder was not running.".into()),
        };
        self.live.active.store(false, Ordering::SeqCst);
        if let Some(e) = self.live.error.lock().unwrap().clone() {
            if result.is_ok() {
                return Err(e);
            }
        }
        result
    }
}

/// Builds a small WAV header utility used by tests and validation.
pub fn wav_header(rate: u32, channels: u16, data_len: u32) -> Vec<u8> {
    let byte_rate = rate * channels as u32 * 2;
    let block_align = channels * 2;
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF");
    h.extend_from_slice(&(36u32.saturating_add(data_len)).to_le_bytes());
    h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes());
    h.extend_from_slice(&1u16.to_le_bytes());
    h.extend_from_slice(&channels.to_le_bytes());
    h.extend_from_slice(&rate.to_le_bytes());
    h.extend_from_slice(&byte_rate.to_le_bytes());
    h.extend_from_slice(&block_align.to_le_bytes());
    h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data");
    h.extend_from_slice(&data_len.to_le_bytes());
    h
}

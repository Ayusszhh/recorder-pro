use crate::commands::{begin_op, load_marker_map, marker_key, markers_after_copy, markers_after_delete, markers_after_rename, save_marker_map, AppState};
use crate::ffmpeg::*;
use crate::ops::*;
use crate::settings::*;
use serde::Serialize;
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::State;

fn update_refs_after_move(state: &AppState, old: &str, new: Option<&str>) {
    let snap = state.playback.snapshot();
    if snap.path.as_deref().map(|p| p.eq_ignore_ascii_case(old)).unwrap_or(false) {
        state.playback.unload();
    }
    let mut bt = state.backing_track.lock().unwrap();
    if bt.as_deref().map(|p| p.eq_ignore_ascii_case(old)).unwrap_or(false) {
        *bt = new.map(|s| s.to_string());
        let val = bt.clone().unwrap_or_default();
        drop(bt);
        {
            let mut s = state.settings.lock().unwrap();
            s.insert("backing_track".into(), json!(val));
        }
        state.save_settings();
    }
}

fn transform_markers(state: &AppState, op: &str, src: &str, dst: &str, begin_ms: u64, end_ms: u64, extra_ms: u64, total_ms: u64, remove_old: bool) -> bool {
    let mut map = load_marker_map(state);
    let sk = marker_key(src);
    let dk = marker_key(dst);
    let mut out = Vec::new();
    if let Some(markers) = map.get(&sk).cloned() {
        for mut m in markers {
            match op {
                "crop" => {
                    if m.time_ms >= begin_ms && m.time_ms <= end_ms {
                        m.time_ms -= begin_ms;
                        out.push(m);
                    }
                }
                "cut" => {
                    if m.time_ms < begin_ms {
                        out.push(m);
                    } else if m.time_ms > end_ms {
                        m.time_ms = m.time_ms.saturating_sub(end_ms.saturating_sub(begin_ms));
                        out.push(m);
                    }
                }
                "reverse" => {
                    if total_ms > 0 {
                        m.time_ms = total_ms.saturating_sub(m.time_ms);
                    }
                    out.push(m);
                }
                "silence" => {
                    if m.time_ms >= begin_ms {
                        m.time_ms = m.time_ms.saturating_add(extra_ms);
                    }
                    out.push(m);
                }
                _ => out.push(m),
            }
        }
    }
    if op == "reverse" {
        out.sort_by_key(|m| m.time_ms);
    }
    let had = map.contains_key(&sk);
    if out.is_empty() {
        map.remove(&dk);
    } else {
        map.insert(dk, out);
    }
    if remove_old {
        map.remove(&sk);
    }
    if had || remove_old {
        save_marker_map(state, &map);
    }
    had
}

#[tauri::command(async)]
pub fn convert_file(state: State<'_, AppState>, path: String, opts: EncodeOpts) -> Result<OperationResult, String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before converting files.".into());
    }
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("Source file not found.".into());
    }
    let name = src.file_name().unwrap_or_default().to_string_lossy().to_string();
    let guard = begin_op(&state, "converting", format!("{}  →  {}", name, codec_label(opts.codec)))?;
    let folder = src.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
    let req = EditRequest { op: "convert".into(), paths: vec![path.clone()], begin_ms: 0, end_ms: 0, stretch: None, duration_ms: 0, preset: None };
    let cancel = state.op_cancel.clone();
    let run = execute_edit(&state.ffmpeg, &req, &opts, &folder, &state.cache_dir.join("work"), &cancel, |p| {
        if let Some(op) = state.op.lock().unwrap().as_mut() {
            op.progress = p;
        }
    });
    let output = match run {
        Ok(o) => o,
        Err(e) => return Err(e),
    };
    let settings = state.settings.lock().unwrap().clone();
    let mut warning: Option<String> = None;
    if get_bool(&settings, "pref_metadata", true) {
        if let Err(e) = apply_default_metadata(&state.ffmpeg, &state.cache_dir, &settings, &output) {
            warning = Some(format!("File converted, but metadata could not be written: {}", e));
        }
    }
    let mut deleted = false;
    let mut remove_src_markers = false;
    if opts.delete_original {
        let out_ok = probe_duration_ms(&state.ffmpeg, &output) > 0;
        if !out_ok {
            warning = Some("The converted file could not be verified, so your original recording was kept.".into());
        } else {
            match fs::remove_file(&src) {
                Ok(_) => {
                    deleted = true;
                    remove_src_markers = true;
                }
                Err(_) => {
                    warning = Some(format!(
                        "Your original recording {} could not be deleted, so it was kept. You now have both files.",
                        name
                    ));
                }
            }
        }
    }
    transform_markers(&state, "convert", &path, &output.to_string_lossy(), 0, 0, 0, 0, remove_src_markers);
    if deleted {
        update_refs_after_move(&state, &path, None);
    }
    let output_s = output.to_string_lossy().to_string();
    drop(guard);
    Ok(OperationResult { output: output_s, warning, deleted_original: deleted })
}

fn op_label(op: &str) -> &'static str {
    match op {
        "cut" => "Cut selection",
        "crop" => "Crop selection",
        "merge" => "Merge",
        "concat" => "Concatenate",
        "stretch" => "Time-stretching",
        "fadein" => "Fading in",
        "fadeout" => "Fading out",
        "normalize" => "Normalizing volume",
        "reverse" => "Reversing audio",
        "silence" => "Inserting silence",
        "cleanup" => "Cleaning up audio",
        _ => "Editing audio",
    }
}

#[tauri::command(async)]
pub fn edit_file(state: State<'_, AppState>, req: EditRequest, opts: EncodeOpts) -> Result<OperationResult, String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before editing files.".into());
    }
    let allowed = ["cut", "crop", "merge", "concat", "stretch", "fadein", "fadeout", "normalize", "reverse", "silence", "cleanup"];
    if !allowed.contains(&req.op.as_str()) {
        return Err(format!("Unknown edit operation: {}", req.op));
    }
    let guard = begin_op(&state, "editing", op_label(&req.op).to_string())?;
    let src0 = PathBuf::from(req.paths.first().ok_or_else(|| "No source file selected.".to_string())?);
    if !src0.is_file() {
        return Err("Source file not found.".into());
    }
    let folder = src0.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
    let cancel = state.op_cancel.clone();
    let run = execute_edit(&state.ffmpeg, &req, &opts, &folder, &state.cache_dir.join("work"), &cancel, |p| {
        if let Some(op) = state.op.lock().unwrap().as_mut() {
            op.progress = p;
        }
    });
    let output = match run {
        Ok(o) => o,
        Err(e) => return Err(e),
    };
    let settings = state.settings.lock().unwrap().clone();
    let mut warning: Option<String> = None;
    if get_bool(&settings, "pref_metadata", true) {
        if let Err(e) = apply_default_metadata(&state.ffmpeg, &state.cache_dir, &settings, &output) {
            warning = Some(format!("File created, but metadata could not be written: {}", e));
        }
    }
    let single_ops = ["cut", "crop", "stretch", "fadein", "fadeout", "normalize", "reverse", "silence", "cleanup"];
    let mut deleted = false;
    let mut remove_src_markers = false;
    if opts.delete_original && single_ops.contains(&req.op.as_str()) {
        let out_ok = probe_duration_ms(&state.ffmpeg, &output) > 0;
        if !out_ok {
            warning = Some("The result could not be read back, so your original recording was kept.".into());
        } else {
            match fs::remove_file(&src0) {
                Ok(_) => {
                    deleted = true;
                    remove_src_markers = true;
                }
                Err(_) => {
                    warning = Some(format!(
                        "Your original recording {} could not be deleted, so it was kept. You now have both files.",
                        src0.file_name().unwrap_or_default().to_string_lossy()
                    ));
                }
            }
        }
    }
    if single_ops.contains(&req.op.as_str()) {
        let total_ms = if req.op == "reverse" { probe_duration_ms(&state.ffmpeg, Path::new(&req.paths[0])) } else { 0 };
        let extra_ms = if req.op == "silence" { req.duration_ms.clamp(10, 3_600_000) } else { 0 };
        transform_markers(&state, &req.op, &req.paths[0], &output.to_string_lossy(), req.begin_ms, req.end_ms, extra_ms, total_ms, remove_src_markers);
    }
    if deleted {
        update_refs_after_move(&state, &req.paths[0], None);
    }
    let output_s = output.to_string_lossy().to_string();
    drop(guard);
    Ok(OperationResult { output: output_s, warning, deleted_original: deleted })
}

#[tauri::command]
pub fn cancel_operation(state: State<'_, AppState>) {
    state.op_cancel.store(true, Ordering::SeqCst);
}

#[tauri::command(async)]
pub fn export_ringtone(state: State<'_, AppState>, path: String) -> Result<String, String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before creating a ringtone.".into());
    }
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("Source file not found.".into());
    }
    let guard = begin_op(&state, "editing", "Creating ringtone copy".into())?;
    let folder = state.current_folder_path();
    let res = convert_for_ringtone(&state.ffmpeg, &state.cache_dir, &folder, &src);
    drop(guard);
    res.map(|p| p.to_string_lossy().to_string())
}

#[tauri::command(async)]
pub fn rename_file(state: State<'_, AppState>, path: String, new_name: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("File not found.".into());
    }
    let parent = src.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
    let old_name = src.file_name().unwrap_or_default().to_string_lossy().to_string();
    let old_ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_string();
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err("Name cannot be empty.".into());
    }
    let mut final_name = sanitize_name(trimmed);
    if !final_name.contains('.') && !old_ext.is_empty() {
        final_name.push('.');
        final_name.push_str(&old_ext);
    }
    if final_name == old_name {
        return Ok(path);
    }
    let dest = parent.join(&final_name);
    let case_only = final_name.to_lowercase() == old_name.to_lowercase();
    if !case_only && dest.exists() {
        return Err(format!("{} already exists.", final_name));
    }
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before renaming files.".into());
    }
    let res = if case_only {
        let tmp = parent.join(format!(".recpro_rename_{}_{}", stamp_nanos(), old_ext));
        fs::rename(&src, &tmp).and_then(|_| fs::rename(&tmp, &dest)).map_err(|e| {
            let _ = fs::rename(&tmp, &src);
            format!("Renaming failed: {}", e)
        })
    } else {
        fs::rename(&src, &dest).or_else(|_| fs::copy(&src, &dest).map(|_| ()).and_then(|_| fs::remove_file(&src))).map_err(|e| format!("Renaming failed: {}", e))
    };
    if let Err(e) = res {
        return Err(e);
    }
    let new_s = dest.to_string_lossy().to_string();
    markers_after_rename(&state, &path, &new_s);
    update_refs_after_move(&state, &path, Some(&new_s));
    Ok(new_s)
}

#[tauri::command]
pub fn delete_file(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let src = PathBuf::from(&path);
    if !src.is_file() {
        return Err("File not found.".into());
    }
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before deleting files.".into());
    }
    let snap = state.playback.snapshot();
    if snap.path.as_deref().map(|p| p.eq_ignore_ascii_case(&path)).unwrap_or(false) {
        state.playback.unload();
    }
    fs::remove_file(&src).map_err(|e| format!("Delete failed: {}. The file may be open in another application.", e))?;
    markers_after_delete(&state, &path);
    update_refs_after_move(&state, &path, None);
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct PasteResult {
    pub copied: Vec<String>,
    pub errors: Vec<String>,
}

fn canonical_parent(p: &Path) -> Option<String> {
    let parent = p.parent()?;
    let canon = fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
    let s = canon.to_string_lossy().to_string();
    Some(if cfg!(windows) { s.to_lowercase() } else { s })
}

#[tauri::command(async)]
pub fn paste_files(state: State<'_, AppState>, paths: Vec<String>, cut: bool, dest_dir: Option<String>) -> Result<PasteResult, String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before pasting files.".into());
    }
    let dest = match dest_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => state.current_folder_path(),
    };
    fs::create_dir_all(&dest).map_err(|e| format!("Cannot open destination folder: {}", e))?;
    let mut copied = Vec::new();
    let mut errors = Vec::new();
    for src_s in paths {
        let src = PathBuf::from(&src_s);
        if !src.is_file() {
            errors.push(format!("Source file not found: {}", src_s));
            continue;
        }
        if cut && canonical_parent(&src) == canonical_parent(&dest) {
            errors.push(format!("{} is already in this folder; nothing to move.", src.file_name().unwrap_or_default().to_string_lossy()));
            continue;
        }
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("");
        let target = if ext.is_empty() { unique_path(&dest, stem, "") } else { unique_path(&dest, stem, ext) };
        let target = if ext.is_empty() {
            let mut c = dest.join(stem);
            let mut i = 1;
            while c.exists() {
                c = dest.join(format!("{}-{}", stem, i));
                i += 1;
            }
            c
        } else {
            target
        };
        match copy_verify(&src, &target) {
            Ok(_) => {
                let target_s = target.to_string_lossy().to_string();
                if cut {
                    match fs::remove_file(&src) {
                        Ok(_) => {
                            markers_after_copy(&state, &src_s, &target_s, true);
                            update_refs_after_move(&state, &src_s, None);
                        }
                        Err(_) => {
                            markers_after_copy(&state, &src_s, &target_s, false);
                            errors.push(format!("Copied {}, but the original could not be deleted. Both files remain.", src.file_name().unwrap_or_default().to_string_lossy()));
                        }
                    }
                } else {
                    markers_after_copy(&state, &src_s, &target_s, false);
                }
                copied.push(target_s);
            }
            Err(e) => errors.push(e),
        }
    }
    Ok(PasteResult { copied, errors })
}

#[derive(Debug, Serialize)]
pub struct ImportResult {
    pub copied: Vec<String>,
    pub failed: Vec<String>,
}

#[tauri::command(async)]
pub fn import_media(state: State<'_, AppState>) -> Result<ImportResult, String> {
    if state.recorder.lock().unwrap().is_some() {
        return Err("Stop recording before importing files.".into());
    }
    #[cfg(target_os = "android")]
    {
        return Err("Importing from device storage is not available in the Android build. Files created by Recorder Pro or placed in its folders are listed automatically.".into());
    }
    #[cfg(not(target_os = "android"))]
    let picked = rfd::FileDialog::new()
        .set_title("Import audio/video")
        .add_filter("Audio and video", &["wav", "mp3", "ogg", "wma", "flac", "opus", "m4a", "spx", "aac", "mka", "mp4", "m4v", "mkv", "avi", "mov", "webm", "wmv", "3gp", "3g2"])
        .pick_files();
    #[cfg(target_os = "android")]
    let picked: Option<Vec<PathBuf>> = None;
    let Some(files) = picked else { return Ok(ImportResult { copied: vec![], failed: vec![] }) };
    let dest = state.current_folder_path();
    fs::create_dir_all(&dest).map_err(|e| format!("Cannot open destination folder: {}", e))?;
    let mut copied = Vec::new();
    let mut failed = Vec::new();
    for src in files {
        let name = src.file_name().unwrap_or_default().to_string_lossy().to_string();
        if !src.is_file() {
            failed.push(format!("{}: file not found", name));
            continue;
        }
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
        if !is_media_ext(&ext) {
            failed.push(format!("{}: format not supported", name));
            continue;
        }
        let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("import");
        let target = unique_path(&dest, stem, &ext);
        match copy_verify(&src, &target) {
            Ok(_) => copied.push(target.to_string_lossy().to_string()),
            Err(e) => failed.push(format!("{}: {}", name, e)),
        }
    }
    Ok(ImportResult { copied, failed })
}

#[tauri::command(async)]
pub fn share_file(state: State<'_, AppState>, path: String) -> Result<(), String> {
    if !Path::new(&path).is_file() {
        return Err("File not found.".into());
    }
    let _ = state;
    crate::commands::set_clipboard_text(&path)
}

/// Opens a recording in another installed Android app (music player, file manager…) through the
/// system "Open with" chooser. Desktop builds do not have this action.
#[tauri::command(async)]
pub fn open_file_with(state: State<'_, AppState>, path: String) -> Result<(), String> {
    if !Path::new(&path).is_file() {
        return Err("File not found.".into());
    }
    #[cfg(target_os = "android")]
    {
        let _ = state;
        crate::android::open_file_with_external(&path)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (state, path);
        Err("Opening a file in another app is only available in the Android build.".into())
    }
}

#[tauri::command]
pub fn reveal_in_folder(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let _ = state;
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("File not found.".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", p.to_string_lossy()))
            .spawn()
            .map_err(|e| format!("Cannot open File Explorer: {}", e))?;
        Ok(())
    }
    #[cfg(target_os = "android")]
    {
        let _ = &p;
        Err("Show in folder is not available on Android. Use Copy path to share the location.".into())
    }
    #[cfg(all(not(windows), not(target_os = "android")))]
    {
        let parent = p.parent().unwrap_or(Path::new("."));
        std::process::Command::new("xdg-open").arg(parent).spawn().map_err(|e| format!("Cannot open folder: {}", e))?;
        Ok(())
    }
}

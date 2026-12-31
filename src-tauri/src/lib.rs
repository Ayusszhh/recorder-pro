// Recorder Pro - offline field recorder and waveform editor.
// Rust + Tauri 2 backend. No network, no telemetry, no third-party services.
// Shared entry point for the Windows desktop build and the Android build.

mod audio;
#[cfg(target_os = "android")]
pub mod android;
mod commands;
mod edit_cmds;
mod ffmpeg;
mod ops;
mod settings;

use commands::AppState;
use tauri::Manager;

fn resolve_ffmpeg(app: &tauri::App) -> std::path::PathBuf {
    let resource_dir = app.path().resource_dir().ok();
    ffmpeg::find_ffmpeg(resource_dir.as_deref())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let builder = tauri::Builder::default().setup(|app| {
        let handle = app.handle();
        let app_data = handle
            .path()
            .app_data_dir()
            .unwrap_or_else(|_| std::path::PathBuf::from(".").join("data"));
        let cache_dir = handle
            .path()
            .app_cache_dir()
            .unwrap_or_else(|_| std::path::PathBuf::from(".").join("cache"));
        let ffmpeg = resolve_ffmpeg(app);
        eprintln!("[recpro] ffmpeg: {}", ffmpeg.display());
        let state = AppState::new(app_data, cache_dir, ffmpeg)
            .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
        app.manage(state);
        #[cfg(target_os = "android")]
        {
            crate::android::request_record_permission();
        }
        Ok(())
    });
    builder
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap,
            commands::list_input_devices,
            commands::set_input_device,
            commands::set_settings,
            commands::clear_recovered,
            commands::select_folder,
            commands::add_folder,
            commands::remove_folder,
            commands::go_home_folder,
            commands::consolidate_private_recordings,
            commands::pick_main_storage_folder,
            commands::get_main_storage,
            commands::clear_main_storage,
            commands::export_to_main_storage,
            commands::list_files,
            commands::get_waveform,
            commands::get_status,
            commands::get_live_frame,
            commands::overwrite_recording,
            commands::open_file,
            commands::close_file,
            commands::set_stretch,
            commands::play_playback,
            commands::pause_playback,
            commands::stop_playback,
            commands::seek_playback,
            commands::set_playback_selection,
            commands::set_playback_loop,
            commands::set_volume,
            commands::set_backing_track,
            commands::get_backing_pcm,
            commands::start_recording,
            commands::toggle_pause_recording,
            commands::stop_recording,
            commands::split_recording,
            commands::read_metadata,
            commands::save_metadata,
            commands::pick_audio_file,
            commands::pick_image_file,
            commands::get_markers,
            commands::save_markers,
            edit_cmds::convert_file,
            edit_cmds::edit_file,
            edit_cmds::cancel_operation,
            edit_cmds::export_ringtone,
            edit_cmds::rename_file,
            edit_cmds::delete_file,
            edit_cmds::paste_files,
            edit_cmds::import_media,
            edit_cmds::share_file,
            edit_cmds::open_file_with,
            edit_cmds::reveal_in_folder,
        ])
        .run(context)
        .expect("error while running Recorder Pro");
}

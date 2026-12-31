/* Recorder Pro — core: i18n, state, Tauri bridge, formatters, toasts, modals */
'use strict';
(() => {
  const RF = (window.RF = window.RF || {});
  const I18N = window.RECPRO_I18N || { en: {}, langs: [] };
  RF.I18N = I18N;

  /* English fallbacks for UI copy that the original app assembled from layouts/code. */
  const CUSTOM_EN = {
    brand_sub: 'Recorder & waveform editor',
    tab_record: 'Record', tab_play: 'Play', tab_tools: 'Edit', tab_convert: 'Convert',
    format: 'Format', sample_rate: 'Sample rate', channels: 'Channels', bitrate: 'Bitrate', quality: 'Quality',
    wakelock_short: 'Keep awake', threshold_before_short: 'Before (s)', threshold_after_short: 'After (s)',
    clear: 'Clear', markers: 'Markers', add_marker: 'Add marker', selection_start: 'Selection start',
    selection_end: 'Selection end', selection_length: 'Length', full_file: 'Whole file', ringtone_short: 'Ringtone copy',
    copy_path: 'Copy path', use_backing: 'Use as backing', show_in_folder: 'Show in folder', overview: 'Overview',
    level: 'Level', new_folder: 'New folder', load_backing: 'Choose backing track',
    sort_date_desc: 'Newest first', sort_date_asc: 'Oldest first', sort_name_asc: 'Name A–Z', sort_name_desc: 'Name Z–A',
    sort_size_desc: 'Largest first', sort_size_asc: 'Smallest first',
    search_placeholder: 'Search recordings', sort_label: 'Sort recordings', select_multiple: 'Select multiple',
    clear_search: 'Clear search', more_actions: 'More actions', recordings: 'Recordings', select_recordings: 'Select recordings',
    ready_to_record: 'Ready to record', ready_sub: 'Press record to capture a take, or pick a file from the library.',
    empty_title: 'No recordings yet', empty_text: 'Press the record button to capture your first take, or import an audio file.',
    empty_search_title: 'Nothing matches', empty_search_text: 'Try a different search or clear the filter.',
    channels_mono: 'Mono', channels_stereo: 'Stereo', channels_dual: 'Mono ×2',
    gain_scale_low: '-20 dB', gain_scale_mid: '0', gain_scale_high: '+20 dB',
    gain_software: 'Software gain', gain_hint: 'Applied to the live input before encoding',
    sync_gain: 'Software gain · also at recording',
    time_limit_none: 'No time limit', time_limit_set: 'Limit: %s', backing_none: 'Backing track: None', backing_set: 'Backing: %s',
    backing_clear: 'Remove backing track', backing_clear_done: 'Backing track cleared',
    backing_dialog_title: 'Backing track', backing_dialog_hint: 'Choose an audio file to play through your speakers while recording. It is mixed into the room through your microphone — use headphones to avoid bleed.',
    backing_current: 'Current backing track', backing_pick: 'Choose audio file…', backing_use_file: 'Use selected file as backing', backing_stop: 'None',
    stretched_length: 'Stretched length', stretch_processing: 'Rendering stretched audio…',
    marker_empty: 'No markers yet. Double-click the waveform or use Add marker.', marker_placeholder: 'Marker label',
    marker_added: 'Marker added', marker_removed: 'Marker removed', marker_saved: 'Marker saved',
    marker_delete: 'Delete marker', marker_at: 'Marker at %s',
    conv_filename_ph: 'Leave empty to keep the current name', conv_hint: 'The original file stays untouched unless you enable “Delete converted files”.', conv_same_format: 'The target format matches the source; the file will be re-encoded.',
    conv_started: 'Conversion started…', conv_done: 'Converted to %s', conv_delete_on: 'Original deleted after conversion',
    conv_cancel_confirm: 'Cancel conversion?',
    rename_title: 'Rename recording', rename_hint: 'Keep or change the extension. Invalid filename characters are replaced automatically.', rename_ph: 'New name', rename_done: 'Renamed', rename_noext_hint: 'Extension kept automatically',
    delete_title: 'Delete recording', delete_confirm: 'Delete “%s”? This cannot be undone.', delete_many_title: 'Delete recordings', delete_many_confirm: 'Delete %d recordings? This cannot be undone.',
    deleted: 'Deleted', deleted_n: '%d files deleted', delete_partial: '%d deleted, %d failed',
    copy_done: '%d file(s) copied to clipboard', cut_done: '%d file(s) cut to clipboard', clipboard_n: '%d file(s) on clipboard', clipboard_cut: '%d file(s) to move',
    clipboard_clear: 'Clipboard cleared', paste_done: 'Pasted %d file(s)', paste_done_moved: 'Moved %d file(s)', paste_partial: 'Pasted %d, %d failed: %s',
    paste_same_folder: 'Clipboard files are already in this folder.', paste_empty: 'Clipboard is empty',
    import_done: 'Imported %d file(s)', import_partial: 'Imported %d, %d failed', import_none: 'No files selected', import_nothing: 'Nothing was imported',
    share_done: 'Path copied to clipboard', share_failed: 'Could not copy path',
    reveal_failed: 'Could not open Explorer', ringtone_done: 'Ringtone copy saved to %s', ringtone_working: 'Creating ringtone copy…',
    recover_title: 'Recovered interrupted recording', recover_title_n: 'Recovered %d interrupted recordings', recover_body: 'These files were rescued from the cache after an unexpected shutdown and moved to the private folder.', recover_dismiss: 'Dismiss', recover_open: 'Open private folder',
    op_default: 'Working…', op_cancel: 'Cancel', op_cancel_done: 'Operation cancelled', op_failed: 'Operation failed',
    merge_title: 'Merge recordings', merge_hint: 'Mix the chosen files into one. Every file starts at the beginning; the loudest peaks are limited automatically to avoid clipping.',
    concat_title: 'Concatenate recordings', concat_hint: 'Join the chosen files end to end in the order shown. Drag items or use the arrows to reorder.',
    files_available: 'Files in this folder', output_order: 'Output order', add_to_order: 'Add', order_empty: 'Add files from the left', total_length: 'Total length', output_name: 'Output file name', output_name_ph: 'Leave empty for automatic name', need_two_files: 'Choose at least two files.', need_one_file: 'Choose at least one file.',
    order_remove: 'Remove', order_up: 'Move up', order_down: 'Move down',
    stretch_title: 'Time-stretching', stretch_hint: 'Change tempo and pitch independently, preview the result live, then export a new file.', stretch_export: 'Export stretched copy', stretch_preview_live: 'Live preview', stretch_reset_done: 'Time-stretch reset', stretch_export_done: 'Stretched copy saved to %s', stretch_preview_unavailable: 'Load a recording to preview stretching.', stretch_playing_note: 'Preview uses the playback engine; use the transport controls to listen.',
    metadata_title: 'Metadata', metadata_hint: 'Tags are written with FFmpeg. Some containers (WAV, raw AAC) have limited tag support.', metadata_saved: 'Metadata saved', metadata_saved_warn: 'Saved, but: %s',
    cover_pick: 'Choose cover…', cover_remove: 'Remove cover', cover_keep: 'Keep existing cover', cover_replace: 'Replace cover', cover_none: 'No cover art', cover_from_file: 'Use cover of current file', metadata_defaults: 'Default tags', metadata_defaults_hint: 'Empty fields fall back to these defaults.',
    time_limit_title: 'Recording time limit', time_limit_hint: 'Recording stops automatically when the limit is reached. Set all fields to zero to disable.', time_limit_set_done: 'Time limit: %s', time_limit_cleared: 'Time limit disabled', time_limit_reached_hint: 'Stopping at the time limit…',
    hours: 'Hours', minutes: 'Minutes', seconds: 'Seconds',
    settings_title: 'Settings', set_storage: 'Storage', set_audio: 'Audio & Record', set_conversion: 'Conversion', set_interface: 'Interface', set_others: 'Others', set_about: 'About',
    set_default_location: 'Default recording location', set_default_location_desc: 'Used for new recordings and as the destination for consolidated private files.',
    set_folders: 'Folders', set_folders_desc: 'Built-in folders plus any custom folders you add.', set_add_folder: 'Add folder…', set_remove_folder: 'Remove custom folder', set_consolidate: 'Move private recordings', set_consolidate_desc: 'Move recordings from the private folder to the current storage target.', set_consolidate_btn: 'Move now', set_consolidated: 'Moved %d file(s)', set_consolidated_err: 'Moved %d, %d error(s)',
    set_name_format: 'Recording name format', set_name_format_desc: 'Timestamp pattern used for new recordings.',
    set_agc: 'Automatic gain control', set_agc_desc: 'Smoothly boosts quiet input and tames loud input while recording.',
    set_metadata_defaults: 'Default metadata', set_metadata_defaults_desc: 'Applied to new recordings by default.', set_meta_artist: 'Artist', set_meta_album: 'Album', set_meta_comment: 'Comment',
    set_write_meta: 'Write metadata on recordings', set_write_meta_desc: 'Embed tags and cover art into recordings and edited files.',
    set_preview_mode: 'Preview mode', set_preview_mode_desc: 'Start recording without saving; useful to test levels. Preview takes are discarded when stopped.', set_agc_pref: 'Automatic gain control (AGC)', set_agc_pref_desc: 'Can also be toggled from the Record panel.',
    set_convert_auto: 'Auto-convert after recording', set_convert_auto_desc: 'Convert each finished recording to the target format below.', set_convert_delete: 'Delete original after conversion', set_convert_delete_desc: 'Only removes the original after the converted file has been verified.',
    set_convert_fmt: 'Target conversion format', set_convert_fmt_desc: 'Codec, sample rate, channels and quality used by auto-convert.',
    set_theme: 'Theme', set_theme_desc: 'Pick one of eight dark and light palettes; the waveform, meters and dialogs follow it.', theme_dark: 'Dark', theme_light: 'Light',
    theme_console: 'Console', theme_studio: 'Studio', theme_midnight: 'Midnight', theme_ember: 'Ember', theme_forest: 'Forest', theme_orchid: 'Orchid', theme_paper: 'Paper', theme_ice: 'Ice',
    mob_new: 'New', mob_library: 'Files', mob_options: 'Options', sheet_library: 'Library', sheet_options: 'Options',
    edit_tools: 'Edit tools', mic_title: 'Microphone', mic_system_default: 'System default', mic_rescan: 'Rescan',
    mic_in_use: 'In use now', mic_pick: 'Choose an input', mic_loading: 'Scanning microphones...', mic_empty: 'No selectable microphones were found. The system default will be used.',
    mic_scan_fail: 'Could not scan microphones: %s', mic_changed: 'Microphone: %s', mic_default_short: 'System default input',
    mic_live_note: 'Recording in progress - the new choice applies to the next take.',
    mic_linux_note: 'Linux: a headset mic in a combo/headphone jack shares the same capture device and switches automatically. Keep System default selected (Rescan refreshes the list).',
    mic_tips_btn: 'Microphone tips', mic_tips_title: 'Clearer microphone audio',
    mic_tips_lead: 'Windows audio enhancements can process the microphone signal before Recorder Pro receives it. For the cleanest, most natural recordings, turn them off for the microphone you use.',
    mic_tips_step1: 'Open Windows Settings (press Win + I).',
    mic_tips_step2: 'Go to System > Sound > Input and select your microphone (on some builds: System > Sound > All sound devices).',
    mic_tips_step3: 'Set Audio enhancements to Off.',
    mic_tips_step4: 'If that option is not shown: open More sound settings (or Additional device properties for the microphone) > Recording tab > your microphone > Properties > Advanced, then clear Enable audio enhancements and Signal enhancements.',
    mic_tips_note: 'The effect toggles inside Recorder Pro only affect this app. Windows enhancements are separate and can add noise suppression, echo cancellation or automatic gain.',
    mic_tips_ok: 'Got it',
    slider_reset_hint: 'Double-click or double-tap to reset',
    fade_in: 'Fade in', fade_out: 'Fade out', normalize: 'Normalize', reverse: 'Reverse', cleanup: 'Cleanup', insert_silence: 'Insert silence',
    fade_in_hint: 'Gradually raises the volume from silence at the start of the recording.', fade_out_hint: 'Gradually lowers the volume to silence at the end of the recording.',
    fade_length: 'Fade length (seconds)', fade_auto_ph: 'Auto', fade_auto_note: 'Leave empty for automatic length (1.5 s or a quarter of the file, whichever is shorter).',
    fade_apply: 'Apply fade', silence_length: 'Silence length (seconds)', silence_hint: 'Inserts silence at the current cursor position. Tap the waveform or play the file to place the cursor first.',
    silence_at: 'Insert at cursor: %s', silence_apply: 'Insert silence',
    cleanup_hint: 'Reduces hiss and rumble, and can lift speech clarity. The original file is kept.', cleanup_apply: 'Clean up copy',
    cleanup_light: 'Light', cleanup_medium: 'Default', cleanup_strong: 'Strong', cleanup_voice: 'Voice',
    cleanup_light_desc: 'Gentle reduction of steady background hiss. Keeps room tone natural.', cleanup_medium_desc: 'Balanced noise reduction and rumble filtering for everyday recordings.',
    cleanup_strong_desc: 'Removes more background noise. Best for noisy field recordings or fans.', cleanup_voice_desc: 'Noise reduction plus presence boost and gentle compression for spoken voice.',
    duration_invalid: 'Enter a value between %s and %s seconds.',
    open_with: 'Open with…', open_with_hint: 'Open this recording in another app such as a music player.',
    main_storage_title: 'Main storage (shared folder)',
    main_storage_desc: 'Choose a folder in shared storage. With file access, recordings are written straight into that folder - no copies are made.',
    main_storage_desc_direct: 'Recordings are written directly into this folder. It is also listed under Folders so its files can be played and edited in place.',
    main_storage_desc_need_access: 'Allow file access for Recorder Pro to write recordings straight into this folder instead of copying them.',
    main_storage_desc_copy: 'This folder is managed by the system folder picker. Finished recordings are copied into it after saving.',
    ms_access_title: 'Allow file access',
    ms_access_desc: 'Android "All files access" lets Recorder Pro save recordings straight into the chosen folder.',
    ms_access_btn: 'Open settings',
    ms_direct_active: 'Direct storage active - recordings are saved here, not copied',
    main_storage_already: 'Already in main storage: %s',
    main_storage_all_here: 'These recordings are already in main storage.',
    ms_choose_folder: 'Choose folder…', ms_change_folder: 'Change folder…', ms_remove: 'Stop using',
    ms_not_set: 'No folder chosen yet', ms_not_set_desc: 'Recordings stay in the app library only.',
    ms_auto_title: 'Record directly in this folder', ms_auto_desc: 'When direct access is not available, each finished recording is copied into the chosen folder.', ms_auto_desc_direct: 'New recordings are saved straight into the chosen folder. Nothing extra is copied.',
    ms_copy_all: 'Copy all recordings to main storage', ms_copying: 'Copying…',
    main_storage_set: 'Main storage: %s', main_storage_removed: 'Main storage folder cleared', main_storage_pick_fail: 'Could not set main storage: %s',
    main_storage_saved: 'Saved to main storage: %s', main_storage_copied: 'Copied to main storage: %s',
    main_storage_copied_n: 'Copied %d file(s) to main storage', main_storage_none_copied: 'Nothing copied to main storage', main_storage_copy_partial: 'Copied %d, failed %d: %s',
    main_storage_none: 'Choose a main storage folder first in Settings › Storage.',
    main_storage_card: 'Main storage', main_storage_choose_short: 'Choose folder…', main_storage_not_set: 'Not set',
    export_main_storage: 'Save to main storage',
    set_language: 'Language', set_language_desc: 'Interface language. Layout direction adapts automatically for Arabic and Persian.',
    set_show_wav: 'Show waveform automatically', set_show_wav_desc: 'Switch to the waveform view when playback starts.', set_vibrate_desc: 'Haptic feedback is not available on desktop.', set_notif_desc: 'Background notification controls are not needed on desktop; the app keeps running while recording.',
    set_keep_awake: 'Prevent sleep while recording', set_keep_awake_desc: 'Keeps the system awake as long as a recording is in progress.', set_compat: 'Hardware sample-rate compatibility', set_compat_desc: 'Original Android option. Desktop capture always negotiates the device mix rate, so this is informational only.',
    set_media_button: 'Headset media button', set_media_button_desc: 'Original Android option for wired headset buttons; not applicable on desktop.',
    set_shortcuts: 'Keyboard shortcuts', set_shortcuts_desc: 'Space plays or pauses (records when idle), R starts or stops recording, Esc stops playback or closes dialogs.',
    about_tagline: 'Fast recorder & waveform editor', about_version: 'Version', about_engine: 'Audio engine', about_engine_val: 'Rust · cpal · FFmpeg', about_license: 'License', about_license_val: 'GPL-3.0',
    about_credit: 'Recorder Pro is a recorder and waveform editor built with Rust, Tauri and cpal. Bundled FFmpeg is a separate GPL executable used for decoding, encoding and filters.',
    about_build: 'Build', about_platform: 'Platform', about_platform_val: 'Windows desktop · Tauri 2 + WebView2',
    preview_running: 'Preview', preview_hint: 'Preview mode — nothing is saved. Press stop to discard.',
    split_no_preview: 'Split is only available while recording.',
    sort_saved: 'Sort order saved', settings_saved: 'Settings saved',
    folder_added: 'Folder added', folder_removed: 'Folder removed', folder_select_err: 'Could not open folder',
    device_html_unavailable: 'Audio device unavailable',
    keyboard_shortcuts_short: 'Space Play · R Record · Esc Stop',
    file_missing: 'The file no longer exists.', reloaded: 'Folder refreshed',
    select_count: '%d selected', tap_to_select: 'Click files to select',
    op_saving: 'Saving recording…', op_loading: 'Opening recording…', op_stretch: 'Time-stretching…',
    close_btn: 'Close', confirm: 'Confirm', apply: 'Apply', done: 'Done', enabled: 'On', current: 'current',
    backing_locked: 'Stop recording before changing the backing track.', backing_set_done: 'Backing track set',
    wave_hint_idle: 'Select a recording or press record to capture a take', marker_fallback: 'Marker', edit_done: 'Saved %s',
    no_change: 'No stretch applied — export re-encodes the original audio.',
    set_metadata_defaults_hint: 'Empty tag fields fall back to these defaults.',
    ffmpeg_ok: 'bundled · OK', ffmpeg_missing: 'not found', settings_autosave: 'Settings are saved automatically.',
    backing: 'Backing', track_stopped: 'Stopped', import_media: 'Import',
    cut_files: 'Cut', copy_files: 'Copy'
  };
  RF.CUSTOM_EN = CUSTOM_EN;
  RF.isAndroid = /Android/i.test(navigator.userAgent || '');
  RF.isWindows = !RF.isAndroid && /Windows/i.test(navigator.userAgent || '');
  RF.isLinux = !RF.isAndroid && !RF.isWindows;

  RF.CODECS = [
    { id: 1, label: 'WAV', ext: 'wav' },
    { id: 2, label: 'MP3', ext: 'mp3' },
    { id: 3, label: 'OGG Vorbis', ext: 'ogg' },
    { id: 4, label: 'WMA', ext: 'wma' },
    { id: 5, label: 'FLAC', ext: 'flac' },
    { id: 6, label: 'OPUS', ext: 'opus' },
    { id: 7, label: 'M4A (AAC)', ext: 'm4a' }
  ];
  RF.RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];
  RF.BITRATES = [24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  RF.NAME_FORMATS = ['%Y%m%d_%H%M%S', '%Y-%m-%d %H.%M.%S', '%Y-%m-%d %Hh%Mm%Ss', '%d%m%Y_%I%M%S_%p', '%d-%m-%Y %I.%M.%S %p', '%d-%m-%Y %Ih%Mm%Ss %p'];
  RF.SORTS = [
    { id: 'date_desc', key: 'sort_date_desc' }, { id: 'date_asc', key: 'sort_date_asc' },
    { id: 'name_asc', key: 'sort_name_asc' }, { id: 'name_desc', key: 'sort_name_desc' },
    { id: 'size_desc', key: 'sort_size_desc' }, { id: 'size_asc', key: 'sort_size_asc' }
  ];

  /* Theme palettes. 1 and 2 keep the original values (1 = dark console, 2 = light studio). */
  RF.THEMES = [
    { id: 1, key: 'console', scheme: 'dark', nameKey: 'theme_console', label: 'Console' },
    { id: 2, key: 'studio', scheme: 'light', nameKey: 'theme_studio', label: 'Studio' },
    { id: 3, key: 'midnight', scheme: 'dark', nameKey: 'theme_midnight', label: 'Midnight' },
    { id: 4, key: 'ember', scheme: 'dark', nameKey: 'theme_ember', label: 'Ember' },
    { id: 5, key: 'forest', scheme: 'dark', nameKey: 'theme_forest', label: 'Forest' },
    { id: 6, key: 'orchid', scheme: 'dark', nameKey: 'theme_orchid', label: 'Orchid' },
    { id: 7, key: 'paper', scheme: 'light', nameKey: 'theme_paper', label: 'Paper' },
    { id: 8, key: 'ice', scheme: 'light', nameKey: 'theme_ice', label: 'Ice' }
  ];
  RF.themeById = (id) => RF.THEMES.find((x) => x.id === Number(id)) || RF.THEMES[0];

  const S = (RF.state = {
    boot: null, settings: {}, folders: [], currentFolder: null,
    entries: [], sort: 'date_desc', query: '',
    activePath: null, activeEntry: null,
    durationMs: 0, peaks: [], sampleRate: 0, channels: 0, waveformKey: '',
    livePeaks: [], liveElapsed: 0, liveMode: null,
    markers: [], sel: { start: 0, end: 0 }, selActive: false,
    view: { start: 0, end: 0 }, zoom: 1,
    status: null, lastMode: 'idle', lastStatusAt: 0,
    clipboard: { paths: [], cut: false },
    selectMode: false, selected: new Set(),
    tab: 'record', dockCollapsed: false,
    recTarget: null, recPreview: false, recStartedAt: 0, recAccumMs: 0, recPausedAt: 0,
    stretchBusyLocal: false, stretchTimer: 0,
    hoverMs: null, drag: null, markerSelected: null, markerDraft: [],
    lang: 1, rtl: false, theme: 1,
    modalOpen: false, modalDismissible: true, modalOnClose: null,
    previewArmed: false, lastRecoveredShown: '',
    opKey: '', lastSavedFolder: '', activeLoadToken: 0,
    markersLoadedFor: null, booted: false, lastSavedPreview: null,
    mic: null, editMode: false
  });

  /* ------------------------------ i18n ------------------------------ */
  function locale() {
    const langs = RF.I18N.langs || [];
    return langs.find((l) => l.value === S.lang) || langs[0] || { strings: {}, rtl: false, native: 'Default' };
  }
  RF.locale = locale;

  function t(key, ...args) {
    const loc = locale();
    let s = (loc && loc.strings && loc.strings[key]);
    if (s === undefined || s === null) s = RF.I18N.en ? RF.I18N.en[key] : undefined;
    if (s === undefined || s === null) s = CUSTOM_EN[key];
    if (s === undefined || s === null) s = key;
    s = String(s);
    if (args.length) {
      let auto = 0;
      s = s.replace(/%(\d+)\$[sd]/g, (m, n) => {
        const v = args[Number(n) - 1];
        return v === undefined ? m : String(v);
      });
      s = s.replace(/%[sd](?!\$)/g, () => {
        const v = args[auto++];
        return v === undefined ? '' : String(v);
      });
    }
    return s;
  }
  RF.t = t;

  RF.applyStaticI18n = (root = document) => {
    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n;
      if (key) el.textContent = t(key);
    });
    root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  };

  RF.applyLanguage = () => {
    S.lang = Number(S.settings.pref_language || 1);
    const loc = locale();
    S.rtl = !!loc.rtl;
    document.documentElement.lang = S.rtl ? 'ar' : 'en';
    document.documentElement.dir = S.rtl ? 'rtl' : 'ltr';
    RF.applyStaticI18n();
    if (RF.onLanguageChanged) RF.onLanguageChanged();
  };

  RF.applyTheme = () => {
    S.theme = Number(S.settings.pref_theme || 1);
    const th = RF.themeById(S.theme);
    S.themeKey = th.key;
    S.scheme = th.scheme;
    const de = document.documentElement;
    de.dataset.theme = th.key;
    de.dataset.scheme = th.scheme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.content = th.scheme === 'light' ? 'light' : 'dark';
    if (RF.onThemeChanged) RF.onThemeChanged(th);
  };

  /* ------------------------------ helpers ------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  RF.$ = $; RF.$$ = $$;

  RF.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  RF.clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  RF.debounce = (fn, ms) => { let h = 0; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };
  RF.throttle = (fn, ms) => { let last = 0, h = 0, la; return (...a) => { la = a; const now = Date.now(); const run = () => { last = now; h = 0; fn(...la); }; if (now - last >= ms) run(); else if (!h) h = setTimeout(run, ms - (now - last)); }; };
  RF.pad2 = (n) => String(n).padStart(2, '0');

  RF.fmtTime = (ms, decimals = 1) => {
    ms = Math.max(0, Number(ms) || 0);
    const totalSec = ms / 1000;
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const ss = decimals > 0 ? s.toFixed(decimals).padStart(decimals > 0 ? 3 + decimals : 2, '0') : String(Math.floor(s)).padStart(2, '0');
    if (h > 0) return `${h}:${RF.pad2(m)}:${ss}`;
    return `${RF.pad2(m)}:${ss}`;
  };
  RF.fmtTimeShort = (ms) => {
    ms = Math.max(0, Number(ms) || 0);
    const totalSec = Math.round(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return h > 0 ? `${h}:${RF.pad2(m)}:${RF.pad2(s)}` : `${RF.pad2(m)}:${RF.pad2(s)}`;
  };
  RF.fmtClock = (ms) => {
    ms = Math.max(0, Number(ms) || 0);
    const totalSec = Math.floor(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${RF.pad2(h)}:${RF.pad2(m)}:${RF.pad2(s)}`;
  };
  RF.fmtBytes = (n) => {
    n = Number(n) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10485760 ? 1 : 0)} MB`;
    return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
  };
  RF.fmtDate = (ms) => {
    if (!ms) return '—';
    const d = new Date(ms);
    try {
      return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: '2-digit' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch (_) {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  };
  RF.fmtDb = (db) => (db === null || db === undefined || !isFinite(db) || db <= -89.5 ? '-∞ dB' : `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`);
  RF.fmtHz = (hz) => `${(Number(hz) / 1000).toFixed(Number(hz) % 1000 === 0 ? 0 : 1)} kHz`;

  RF.b64ToPath = (p) => p;

  RF.sampleNameFormat = (index, d = new Date()) => {
    const Y = d.getFullYear();
    const M = RF.pad2(d.getMonth() + 1);
    const D = RF.pad2(d.getDate());
    const H = RF.pad2(d.getHours());
    const Min = RF.pad2(d.getMinutes());
    const Sec = RF.pad2(d.getSeconds());
    let h12 = d.getHours() % 12; if (h12 === 0) h12 = 12;
    const ampm = d.getHours() >= 12 ? 'PM' : 'AM';
    switch (Number(index) || 0) {
      case 1: return `${Y}-${M}-${D} ${H}.${Min}.${Sec}`;
      case 2: return `${Y}-${M}-${D} ${H}h${Min}m${Sec}s`;
      case 3: return `${D}${M}${Y}_${RF.pad2(h12)}${Min}${Sec}_${ampm}`;
      case 4: return `${D}-${M}-${Y} ${RF.pad2(h12)}.${Min}.${Sec} ${ampm}`;
      case 5: return `${D}-${M}-${Y} ${RF.pad2(h12)}h${Min}m${Sec}s ${ampm}`;
      default: return `${Y}${M}${D}_${H}${Min}${Sec}`;
    }
  };

  RF.codecById = (id) => RF.CODECS.find((c) => c.id === Number(id)) || RF.CODECS[1];
  RF.codecLabel = (id) => RF.codecById(id).label;
  RF.codecExtOfPath = (p) => {
    const m = /\.([a-z0-9]+)$/i.exec(p || '');
    return m ? m[1].toLowerCase() : '';
  };
  RF.stemOf = (p) => {
    const name = String(p || '').split(/[\\/]/).pop() || '';
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(0, i) : name;
  };
  RF.baseName = (p) => String(p || '').split(/[\\/]/).pop() || '';

  /* ------------------------------ Tauri bridge ------------------------------ */
  RF.invoke = async (cmd, args) => {
    if (!window.__TAURI__ || !window.__TAURI__.core || !window.__TAURI__.core.invoke) {
      throw new Error('Tauri bridge is not available.');
    }
    try {
      const r = await window.__TAURI__.core.invoke(cmd, args || {});
      return r;
    } catch (e) {
      if (typeof e === 'string') throw new Error(e);
      if (e && e.message) throw new Error(e.message);
      throw new Error(String(e));
    }
  };
  RF.err = (e) => (e && e.message ? e.message : String(e || 'Unknown error'));

  RF.saveSettings = async (patch) => {
    const merged = await RF.invoke('set_settings', { patch });
    S.settings = merged || S.settings;
    return S.settings;
  };
  RF.setSetting = async (key, value) => {
    S.settings[key] = value;
    return RF.saveSettings({ [key]: value });
  };

  /* ------------------------------ toasts ------------------------------ */
  RF.toast = (msg, tone = 'info', ms = 3600) => {
    const host = $('#toasts');
    if (!host) return;
    const ico = { ok: 'check-circle', error: 'alert-circle', warn: 'alert-triangle', info: 'info' }[tone] || 'info';
    const el = document.createElement('div');
    el.className = 'toast';
    el.dataset.tone = tone;
    el.innerHTML = `<span class="t-ico">${RF.icon(ico, 'sm')}</span><span class="t-msg">${RF.esc(msg)}</span>`;
    host.appendChild(el);
    while (host.children.length > 4) host.removeChild(host.firstElementChild);
    let gone = false;
    const dismiss = () => {
      if (gone) return; gone = true;
      el.classList.add('out');
      setTimeout(() => el.remove(), 240);
    };
    el.addEventListener('click', dismiss);
    setTimeout(dismiss, ms);
  };

  /* ------------------------------ modal engine ------------------------------ */
  RF.openModal = (opts = {}) => {
    const backdrop = $('#modalBackdrop');
    const modal = $('#modal');
    modal.className = 'modal' + (opts.size ? ' ' + opts.size : '');
    $('#modalIcon').innerHTML = opts.icon ? RF.icon(opts.icon) : '';
    $('#modalTitle').textContent = opts.title || '';
    const body = $('#modalBody');
    body.className = 'modal-body' + (opts.bodyClass ? ' ' + opts.bodyClass : '');
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else { body.innerHTML = ''; if (opts.body) body.appendChild(opts.body); }
    const foot = $('#modalFoot');
    foot.className = 'modal-foot' + (opts.footClass ? ' ' + opts.footClass : '');
    if (typeof opts.foot === 'string') foot.innerHTML = opts.foot;
    else { foot.innerHTML = ''; if (opts.foot) foot.appendChild(opts.foot); }
    const closeBtn = $('#modalClose');
    closeBtn.innerHTML = RF.icon('x', 'sm');
    closeBtn.title = t('close_btn') || 'Close';
    S.modalOpen = true;
    S.modalDismissible = opts.dismissible !== false;
    S.modalOnClose = opts.onClose || null;
    backdrop.hidden = false;
    document.body.dataset.modal = 'open';
    if (typeof opts.onOpen === 'function') opts.onOpen(body, foot, RF.closeModal);
    const focusable = modal.querySelector('[autofocus], input:not([type=hidden]), select, textarea, button.primary, button.btn.primary');
    if (focusable && opts.focus !== false) setTimeout(() => { try { focusable.focus(); if (focusable.select) focusable.select(); } catch (_) {} }, 40);
    return modal;
  };

  RF.closeModal = (force = false) => {
    const backdrop = $('#modalBackdrop');
    if (!S.modalOpen) return;
    if (!force && !S.modalDismissible) return;
    S.modalOpen = false;
    backdrop.hidden = true;
    document.body.dataset.modal = 'closed';
    const cb = S.modalOnClose; S.modalOnClose = null; S.modalDismissible = true;
    // Cancel any pending confirm resolves
    if (RF._confirmResolve) { const r = RF._confirmResolve; RF._confirmResolve = null; r(false); }
    if (typeof cb === 'function') { try { cb(); } catch (e) { console.error(e); } }
  };

  RF.confirm = (opts = {}) => new Promise((resolve) => {
    RF._confirmResolve = resolve;
    const danger = opts.tone === 'danger';
    RF.openModal({
      title: opts.title || t('confirm') || 'Confirm',
      icon: opts.icon || (danger ? 'alert-triangle' : 'info'),
      size: opts.size || '',
      body: `<p class="lead">${opts.html || RF.esc(opts.message || '')}</p>`,
      foot: `<button class="btn ghost" data-act="cancel">${RF.esc(opts.cancelLabel || t('cancel'))}</button>
             <button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok">${RF.esc(opts.confirmLabel || t('ok'))}</button>`,
      onOpen: (body, foot, close) => {
        foot.querySelector('[data-act="cancel"]').addEventListener('click', () => close());
        foot.querySelector('[data-act="ok"]').addEventListener('click', () => {
          if (RF._confirmResolve) { const r = RF._confirmResolve; RF._confirmResolve = null; r(true); }
          RF.closeModal(true);
        });
      },
      onClose: () => {
        if (RF._confirmResolve) { const r = RF._confirmResolve; RF._confirmResolve = null; r(false); }
      }
    });
  });

  RF.setModalBusy = (busy, text) => {
    const foot = $('#modalFoot');
    if (!foot) return;
    foot.querySelectorAll('button').forEach((b) => { if (b.dataset.busyIgnore !== '1') b.disabled = !!busy; });
    const info = foot.querySelector('.foot-info');
    if (info && text) info.textContent = text;
  };
})();

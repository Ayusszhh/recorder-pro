// Android platform helpers (JNI): native library folder, microphone permission,
// clipboard, wake lock. Only compiled for Android targets.
#![cfg(target_os = "android")]

use jni::objects::{GlobalRef, JObject, JString, JValue};
use jni::JavaVM;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const RECORD_AUDIO: &str = "android.permission.RECORD_AUDIO";

static WAKE_LOCK: Mutex<Option<GlobalRef>> = Mutex::new(None);
static LIB_DIR: OnceLock<Option<PathBuf>> = OnceLock::new();
/// Global reference to the current MainActivity (attached from Kotlin). ndk_context's context
/// is the Application object, which cannot show permission dialogs, so Activity calls go through
/// this reference.
static ACTIVITY: Mutex<Option<GlobalRef>> = Mutex::new(None);

#[no_mangle]
pub extern "system" fn Java_studio_recpro_desktop_MainActivity_nativeAttachActivity<'local>(
    env: jni::JNIEnv<'local>,
    this: JObject<'local>,
) {
    if let Ok(global) = env.new_global_ref(this) {
        if let Ok(mut slot) = ACTIVITY.lock() {
            *slot = Some(global);
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_studio_recpro_desktop_MainActivity_nativeDetachActivity<'local>(
    env: jni::JNIEnv<'local>,
    _this: JObject<'local>,
) {
    if let Ok(true) = env.exception_check() {
        let _ = env.exception_clear();
    }
    if let Ok(mut slot) = ACTIVITY.lock() {
        *slot = None;
    }
}

/// Runs `f` with the attached MainActivity object. Safe from any thread; clears JNI exceptions.
fn with_activity<F, R>(f: F) -> Option<R>
where
    F: FnOnce(&mut jni::JNIEnv<'_>, &JObject<'_>) -> Option<R>,
{
    let global = ACTIVITY.lock().ok()?.clone()?;
    let ctx = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
    let mut guard = vm.attach_current_thread().ok()?;
    let env: &mut jni::JNIEnv = &mut guard;
    let result: Result<Option<R>, jni::errors::Error> = env.with_local_frame(32, |env| {
        let activity = env.new_local_ref(global.as_obj())?;
        Ok(f(env, &activity))
    });
    if let Ok(true) = env.exception_check() {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }
    result.ok().flatten()
}

/// Runs `f` with the Android Activity context on the current thread.
/// Every local reference lives in a scratch JNI local frame and any pending Java
/// exception is logged and cleared before returning, so native code never resumes
/// with a pending exception (which would abort the process).
fn with_env<F, R>(f: F) -> Option<R>
where
    F: FnOnce(&mut jni::JNIEnv<'_>, &JObject<'_>) -> Option<R>,
{
    let ctx = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(ctx.vm().cast()) }.ok()?;
    let mut guard = vm.attach_current_thread().ok()?;
    let env: &mut jni::JNIEnv = &mut guard;
    let activity_ptr = ctx.context() as jni::sys::jobject;
    let result: Result<Option<R>, jni::errors::Error> = env.with_local_frame(48, |env| {
        // Local ref created inside the scratch frame so it is released on return.
        let activity = unsafe { JObject::from_raw(activity_ptr) };
        Ok(f(env, &activity))
    });
    if let Ok(true) = env.exception_check() {
        let _ = env.exception_describe();
        let _ = env.exception_clear();
    }
    match result {
        Ok(v) => v,
        Err(_) => None,
    }
}

/// Directory that holds the APK's native libraries (librecpro_lib.so, libffmpeg.so).
pub fn native_lib_dir() -> Option<PathBuf> {
    LIB_DIR.get_or_init(resolve_native_lib_dir).clone()
}

fn resolve_native_lib_dir() -> Option<PathBuf> {
    let via_jni = with_env(|env, activity| {
        let app_info = env
            .call_method(activity, "getApplicationInfo", "()Landroid/content/pm/ApplicationInfo;", &[])
            .ok()?
            .l()
            .ok()?;
        let dir = env.get_field(&app_info, "nativeLibraryDir", "Ljava/lang/String;").ok()?.l().ok()?;
        let s: String = env.get_string(&JString::from(dir)).ok()?.into();
        if s.is_empty() {
            None
        } else {
            Some(PathBuf::from(s))
        }
    });
    if let Some(dir) = via_jni {
        if dir.join("librecpro_lib.so").is_file() || dir.join("libffmpeg.so").is_file() {
            return Some(dir);
        }
    }
    // Fallback: locate our own loaded library from /proc/self/maps.
    if let Ok(maps) = fs::read_to_string("/proc/self/maps") {
        for line in maps.lines() {
            for token in line.split_whitespace() {
                if token.ends_with("/librecpro_lib.so") {
                    if let Some(p) = PathBuf::from(token).parent() {
                        return Some(p.to_path_buf());
                    }
                }
            }
        }
        for line in maps.lines() {
            for token in line.split_whitespace() {
                if token.contains("/lib/") && token.ends_with(".so") && token.starts_with("/data/app/") {
                    if let Some(p) = PathBuf::from(token).parent() {
                        return Some(p.to_path_buf());
                    }
                }
            }
        }
    }
    None
}

pub fn has_record_permission() -> bool {
    with_env(|env, activity| {
        let jperm = env.new_string(RECORD_AUDIO).ok()?;
        let jperm_obj: JObject = jperm.into();
        let res = env
            .call_method(activity, "checkSelfPermission", "(Ljava/lang/String;)I", &[JValue::Object(&jperm_obj)])
            .ok()?
            .i()
            .ok()?;
        Some(res == 0) // PackageManager.PERMISSION_GRANTED
    })
    .unwrap_or(false)
}

/// Asks MainActivity (on its UI thread) to show the system microphone permission dialog.
/// The Application context from ndk_context cannot request permissions, so this goes through
/// the Activity global reference attached by MainActivity.nativeAttachActivity().
/// Safe to call from any thread; never throws or leaves a JNI exception pending.
pub fn request_record_permission() {
    if has_record_permission() {
        return;
    }
    let _ = with_activity(|env, activity| {
        env.call_method(activity, "requestRecordPermission", "()V", &[]).ok()?;
        Some(())
    });
}

pub fn clipboard_set(text: &str) -> Result<(), String> {
    let ok = with_env(|env, activity| {
        let svc_name = env.new_string("clipboard").ok()?;
        let svc_name_obj: JObject = svc_name.into();
        let svc = env
            .call_method(activity, "getSystemService", "(Ljava/lang/String;)Ljava/lang/Object;", &[JValue::Object(&svc_name_obj)])
            .ok()?
            .l()
            .ok()?;
        let jtext = env.new_string(text).ok()?;
        let jtext_obj: JObject = jtext.into();
        env.call_method(&svc, "setText", "(Ljava/lang/CharSequence;)V", &[JValue::Object(&jtext_obj)]).ok()?;
        Some(())
    });
    match ok {
        Some(_) => Ok(()),
        None => Err("Cannot access the Android clipboard.".into()),
    }
}

/// Keeps the CPU running while a recording is in progress using a PARTIAL_WAKE_LOCK.
/// Requires the WAKE_LOCK permission declared in the manifest.
pub fn keep_awake(on: bool) {
    let mut guard = match WAKE_LOCK.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if on {
        if guard.is_some() {
            return;
        }
        let lock = with_env(|env, activity| {
            let svc_name = env.new_string("power").ok()?;
            let svc_name_obj: JObject = svc_name.into();
            let pm = env
                .call_method(activity, "getSystemService", "(Ljava/lang/String;)Ljava/lang/Object;", &[JValue::Object(&svc_name_obj)])
                .ok()?
                .l()
                .ok()?;
            let tag = env.new_string("recpro:recording").ok()?;
            let tag_obj: JObject = tag.into();
            // PARTIAL_WAKE_LOCK (1) | ON_AFTER_RELEASE (0x20000000)
            let wl = env
                .call_method(
                    &pm,
                    "newWakeLock",
                    "(ILjava/lang/String;)Landroid/os/PowerManager$WakeLock;",
                    &[JValue::Int(1 | 0x2000_0000), JValue::Object(&tag_obj)],
                )
                .ok()?
                .l()
                .ok()?;
            env.call_method(&wl, "setReferenceCounted", "(Z)V", &[JValue::Bool(0)]).ok()?;
            env.call_method(&wl, "acquire", "()V", &[]).ok()?;
            env.new_global_ref(wl).ok()
        });
        *guard = lock;
    } else if let Some(lock) = guard.take() {
        let _ = with_env(|env, _activity| {
            env.call_method(lock.as_obj(), "release", "()V", &[]).ok()?;
            Some(())
        });
    }
}

/* ------------------------------ main storage (SAF folder) ------------------------------ */

#[derive(Debug, Clone)]
pub struct MainPickOutcome {
    pub ok: bool,
    pub uri: String,
    pub name: String,
    pub path: String,
    pub error: String,
}

struct MainPickState {
    picking: bool,
    outcome: Option<MainPickOutcome>,
}

static MAIN_PICK: Mutex<MainPickState> = Mutex::new(MainPickState { picking: false, outcome: None });

/// Called from Kotlin when the system folder picker (ACTION_OPEN_DOCUMENT_TREE) finishes.
#[no_mangle]
pub extern "system" fn Java_studio_recpro_desktop_MainActivity_nativeOnMainStoragePicked<'local>(
    mut env: jni::JNIEnv<'local>,
    _this: JObject<'local>,
    uri: JString<'local>,
    name: JString<'local>,
    path: JString<'local>,
    ok: jni::sys::jboolean,
    error: JString<'local>,
) {
    let text = |env: &mut jni::JNIEnv<'local>, s: &JString<'local>| -> String {
        env.get_string(s).map(|js| js.into()).unwrap_or_default()
    };
    let outcome = MainPickOutcome {
        ok: ok != 0,
        uri: text(&mut env, &uri),
        name: text(&mut env, &name),
        path: text(&mut env, &path),
        error: text(&mut env, &error),
    };
    if let Ok(mut st) = MAIN_PICK.lock() {
        st.picking = false;
        st.outcome = Some(outcome);
    }
}

/// Opens the Android system folder picker on the UI thread. The result arrives asynchronously
/// through `nativeOnMainStoragePicked` and is collected with `poll_main_pick`.
pub fn pick_main_storage_folder() -> Result<(), String> {
    if let Ok(mut st) = MAIN_PICK.lock() {
        st.picking = true;
        st.outcome = None;
    }
    let sent = with_activity(|env, activity| {
        env.call_method(activity, "pickMainStorageFolder", "()V", &[]).ok()?;
        Some(())
    });
    if sent.is_none() {
        if let Ok(mut st) = MAIN_PICK.lock() {
            st.picking = false;
            st.outcome = Some(MainPickOutcome {
                ok: false,
                uri: String::new(),
                name: String::new(),
                path: String::new(),
                error: "Could not open the Android folder picker.".into(),
            });
        }
        return Err("Could not open the Android folder picker.".into());
    }
    Ok(())
}

/// Returns (picker still open, one-shot picker outcome).
pub fn poll_main_pick() -> (bool, Option<MainPickOutcome>) {
    match MAIN_PICK.lock() {
        Ok(mut st) => (st.picking, st.outcome.take()),
        Err(_) => (false, None),
    }
}

/// Copies a local file into the chosen SAF folder. Returns (document URI, final display name).
pub fn save_file_to_main_storage(tree_uri: &str, src_path: &str, display_name: &str) -> Result<(String, String), String> {
    let res = with_activity(|env, activity| {
        let jt = env.new_string(tree_uri).ok()?;
        let jp = env.new_string(src_path).ok()?;
        let jn = env.new_string(display_name).ok()?;
        let jt_obj: JObject = jt.into();
        let jp_obj: JObject = jp.into();
        let jn_obj: JObject = jn.into();
        let out = env
            .call_method(
                activity,
                "saveFileToTree",
                "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                &[JValue::Object(&jt_obj), JValue::Object(&jp_obj), JValue::Object(&jn_obj)],
            )
            .ok()?
            .l()
            .ok()?;
        let s: String = env.get_string(&JString::from(out)).ok()?.into();
        Some(s)
    })
    .ok_or_else(|| "The main storage folder could not be reached.".to_string())?;
    if let Some(rest) = res.strip_prefix("OK:") {
        let mut parts = rest.splitn(2, '|');
        let uri = parts.next().unwrap_or("").to_string();
        let name = parts.next().unwrap_or(display_name).to_string();
        if uri.is_empty() {
            Err("The main storage folder did not return a saved file.".into())
        } else {
            Ok((uri, name))
        }
    } else if let Some(msg) = res.strip_prefix("ERR:") {
        Err(if msg.is_empty() { "Could not save to the chosen folder.".to_string() } else { msg.to_string() })
    } else {
        Err("Could not save to the chosen folder.".into())
    }
}

/// Releases the persisted SAF permission of a tree URI (when the user stops using it).
pub fn release_tree_permission(tree_uri: &str) {
    let _ = with_activity(|env, activity| {
        let jt = env.new_string(tree_uri).ok()?;
        let jt_obj: JObject = jt.into();
        env.call_method(activity, "releaseTreePermission", "(Ljava/lang/String;)V", &[JValue::Object(&jt_obj)]).ok()?;
        Some(())
    });
}

/// True on Android 11+ when the user granted "All files access" (needed to record straight into a shared folder).
pub fn has_all_files_access() -> bool {
    with_activity(|env, activity| {
        let res = env.call_method(activity, "hasAllFilesAccess", "()Z", &[]).ok()?.z().ok()?;
        Some(res)
    })
    .unwrap_or(false)
}

/// Opens the system "All files access" screen for Recorder Pro.
pub fn open_all_files_access_settings() -> Result<(), String> {
    let sent = with_activity(|env, activity| {
        env.call_method(activity, "openAllFilesAccessSettings", "()V", &[]).ok()?;
        Some(())
    });
    if sent.is_some() {
        Ok(())
    } else {
        Err("Could not open the file access settings.".into())
    }
}

/// Absolute filesystem path for a local-storage SAF tree URI ("" when the provider is not local storage).
pub fn tree_fs_path(tree_uri: &str) -> String {
    with_activity(|env, activity| {
        let jt = env.new_string(tree_uri).ok()?;
        let jt_obj: JObject = jt.into();
        let out = env
            .call_method(activity, "treeFsPath", "(Ljava/lang/String;)Ljava/lang/String;", &[JValue::Object(&jt_obj)])
            .ok()?
            .l()
            .ok()?;
        let s: String = env.get_string(&JString::from(out)).ok()?.into();
        Some(s)
    })
    .unwrap_or_default()
}

/// Opens a file from the app data folder in another installed app through our FileProvider chooser.
pub fn open_file_with_external(path: &str) -> Result<(), String> {
    let msg = with_activity(|env, activity| {
        let jp = env.new_string(path).ok()?;
        let jp_obj: JObject = jp.into();
        let out = env
            .call_method(activity, "openFileWith", "(Ljava/lang/String;)Ljava/lang/String;", &[JValue::Object(&jp_obj)])
            .ok()?
            .l()
            .ok()?;
        let s: String = env.get_string(&JString::from(out)).ok()?.into();
        Some(s)
    })
    .unwrap_or_else(|| "Could not open the file with another app.".into());
    if msg.is_empty() {
        Ok(())
    } else {
        Err(msg)
    }
}

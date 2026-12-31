package studio.recpro.desktop

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class MainActivity : TauriActivity() {
  private var softwareLayerApplied = false
  private val retryHandler = Handler(Looper.getMainLooper())
  private var attempts = 0
  private var insetsCss: String? = null
  private var insetsSeq = 0

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    attachNative()
    applySystemBarInsets()
    if (isEmulator()) {
      // Some emulator GPU backends (SwiftShader) do not composite hardware accelerated
      // 2D canvas layers inside the WebView. Emulators get a software WebView layer so the
      // waveform canvas is visible there; real devices keep full hardware acceleration.
      scheduleSoftwareLayer()
    }
    // Ask for the microphone permission right after the first screen appears.
    window.decorView.postDelayed({ requestRecordPermissionIfNeeded() }, 450)
  }

  override fun onResume() {
    super.onResume()
    if (isEmulator() && !softwareLayerApplied) scheduleSoftwareLayer()
    retryHandler.postDelayed({ applyInsetsToWebView(0) }, 250)
  }

  /**
   * Android 15+ draws apps edge-to-edge behind the status and navigation bars. WebView's
   * env(safe-area-inset-*) reports display cutouts but not always the system bars, so the
   * real insets are forwarded to the page as CSS variables (--safe-top/right/bottom/left).
   */
  private fun applySystemBarInsets() {
    val root = findViewById<View>(android.R.id.content) ?: return
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val density = resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
      fun dp(px: Int): String = String.format(Locale.US, "%.2f", px / density)
      insetsCss = "s.setProperty('--safe-top','${dp(bars.top)}px');" +
        "s.setProperty('--safe-right','${dp(bars.right)}px');" +
        "s.setProperty('--safe-bottom','${dp(bars.bottom)}px');" +
        "s.setProperty('--safe-left','${dp(bars.left)}px');"
      v.post { applyInsetsToWebView(0) }
      insets
    }
    ViewCompat.requestApplyInsets(root)
  }

  private fun applyInsetsToWebView(attempt: Int) {
    val css = insetsCss ?: return
    val seq = ++insetsSeq
    fun later(delay: Long) {
      retryHandler.postDelayed({ if (seq == insetsSeq) applyInsetsToWebView(attempt + 1) }, delay)
    }
    val webView = findWebView(window.decorView)
    if (webView == null) {
      if (attempt < 40) later(250)
      return
    }
    val loaded = webView.progress >= 100 && (webView.url ?: "").contains("tauri.localhost")
    if (!loaded && attempt < 50) {
      later(300)
      return
    }
    webView.evaluateJavascript("(function(){try{var s=document.documentElement.style;$css}catch(e){}})()", null)
    if (attempt < 6) later(400)
  }

  override fun onDestroy() {
    try {
      nativeDetachActivity()
    } catch (_: Throwable) {
    }
    super.onDestroy()
  }

  private fun attachNative() {
    try {
      nativeAttachActivity()
    } catch (_: Throwable) {
    }
  }

  /** Registers this Activity with the Rust engine (see android.rs). */
  @Keep
  external fun nativeAttachActivity()

  @Keep
  external fun nativeDetachActivity()

  /** True when RECORD_AUDIO is currently granted. Callable through JNI. */
  @Keep
  fun hasRecordPermission(): Boolean =
    checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  /**
   * Shows the system microphone permission dialog if needed. Safe to call from any thread
   * (JNI callers included): the actual request is posted to the UI thread.
   */
  @Keep
  fun requestRecordPermission() {
    runOnUiThread {
      try {
        requestRecordPermissionIfNeeded()
      } catch (_: Throwable) {
      }
    }
  }

  private fun requestRecordPermissionIfNeeded() {
    if (!hasRecordPermission()) {
      try {
        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_RECORD_AUDIO)
      } catch (_: Throwable) {
      }
    }
  }

  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<out String>,
    grantResults: IntArray
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    // Nothing else to do here: the Rust engine re-checks the grant state before recording
    // and the web UI shows its own message if permission was denied.
  }

  /* ------------------------------ main storage (SAF) + opening files in other apps ------------------------------ */

  /** Opens the system folder picker for the main storage folder; the result goes to Rust. */
  @Keep
  fun pickMainStorageFolder() {
    runOnUiThread {
      try {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
          addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
              Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
              Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
          )
        }
        startActivityForResult(intent, REQUEST_PICK_MAIN_STORAGE)
      } catch (_: Throwable) {
        nativeOnMainStoragePicked("", "", "", false, "The system folder picker is not available on this device.")
      }
    }
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode == REQUEST_PICK_MAIN_STORAGE) {
      val uri = data?.data
      if (resultCode == Activity.RESULT_OK && uri != null) {
        val granted = data.flags and (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        try {
          contentResolver.takePersistableUriPermission(
            uri,
            granted or Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
          )
        } catch (_: Throwable) {
        }
        val canWrite = try {
          contentResolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission }
        } catch (_: Throwable) {
          false
        }
        if (!canWrite) {
          nativeOnMainStoragePicked("", "", "", false, "Recorder Pro could not get write access to that folder.")
        } else {
          val label = describeTree(uri)
          nativeOnMainStoragePicked(uri.toString(), label.first, label.second, true, "")
        }
      } else {
        nativeOnMainStoragePicked("", "", "", false, "")
      }
      return
    }
    super.onActivityResult(requestCode, resultCode, data)
  }

  /** Human readable folder name + location for a SAF tree URI. */
  private fun describeTree(uri: Uri): Pair<String, String> {
    val authority = uri.authority ?: ""
    val docId = try {
      DocumentsContract.getTreeDocumentId(uri)
    } catch (_: Throwable) {
      ""
    }
    if (authority == "com.android.externalstorage.documents") {
      val idx = docId.indexOf(':')
      val vol = if (idx >= 0) docId.substring(0, idx) else docId
      val rel = if (idx >= 0) docId.substring(idx + 1).trim('/') else ""
      val volLabel = if (vol.equals("primary", true)) "Internal storage" else "SD card"
      val segs = rel.split('/').filter { it.isNotEmpty() }
      val name = segs.lastOrNull() ?: volLabel
      val path = if (rel.isEmpty()) volLabel else "$volLabel/$rel"
      return Pair(name, path)
    }
    var display = ""
    try {
      val docUri = DocumentsContract.buildDocumentUriUsingTree(uri, docId)
      contentResolver.query(docUri, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) display = c.getString(0) ?: ""
      }
    } catch (_: Throwable) {
    }
    val decoded = Uri.decode(docId)
    val rel = when {
      decoded.startsWith("raw:/storage/emulated/0/") -> decoded.removePrefix("raw:/storage/emulated/0/").trim('/')
      decoded.startsWith("raw:") -> decoded.removePrefix("raw:").trim('/')
      decoded.startsWith("primary:") -> decoded.removePrefix("primary:").trim('/')
      decoded.contains(':') -> decoded.substringAfter(':').trim('/')
      else -> decoded.trim('/')
    }
    val segs = rel.split('/').filter { it.isNotEmpty() }
    val name = display.ifEmpty { segs.lastOrNull() ?: "Main storage" }
    val path = when {
      decoded.startsWith("raw:/storage/emulated/0/") || decoded.startsWith("primary:") ->
        if (rel.isEmpty()) "Internal storage" else "Internal storage/$rel"
      rel.isNotEmpty() -> rel
      else -> uri.toString()
    }
    return Pair(name, path)
  }

  private fun mimeTypeFor(name: String): String {
    val ext = name.substringAfterLast('.', "").lowercase(Locale.US)
    val mapped = try {
      MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
    } catch (_: Throwable) {
      null
    }
    if (!mapped.isNullOrEmpty()) return mapped
    return when (ext) {
      "mp3" -> "audio/mpeg"
      "wav" -> "audio/x-wav"
      "ogg" -> "audio/ogg"
      "opus" -> "audio/opus"
      "flac" -> "audio/flac"
      "m4a", "aac" -> "audio/mp4"
      "wma" -> "audio/x-ms-wma"
      "mka" -> "audio/x-matroska"
      "mp4", "m4v" -> "video/mp4"
      "mkv" -> "video/x-matroska"
      "webm" -> "video/webm"
      "mov" -> "video/quicktime"
      "avi" -> "video/x-msvideo"
      "3gp", "3g2" -> "video/3gpp"
      else -> "application/octet-stream"
    }
  }

  private fun sanitizeFileName(name: String): String {
    val cleaned = name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().trimEnd('.')
    return cleaned.ifEmpty { "recording" }
  }

  /** Display names and sizes of the documents directly inside the chosen tree folder. */
  private fun treeChildren(treeUri: Uri): Map<String, Long> {
    val out = HashMap<String, Long>()
    try {
      val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
      val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId)
      contentResolver.query(
        childrenUri,
        arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE),
        null, null, null
      )?.use { c ->
        while (c.moveToNext()) {
          val n = c.getString(0) ?: continue
          val sz = if (c.isNull(1)) -1L else c.getLong(1)
          out[n] = sz
        }
      }
    } catch (_: Throwable) {
    }
    return out
  }

  private fun findChildUri(treeUri: Uri, name: String): Uri? {
    try {
      val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
      val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, treeDocId)
      contentResolver.query(
        childrenUri,
        arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME),
        null, null, null
      )?.use { c ->
        while (c.moveToNext()) {
          if (c.getString(1) == name) {
            val docId = c.getString(0) ?: continue
            return DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
          }
        }
      }
    } catch (_: Throwable) {
    }
    return null
  }

  /**
   * Copies [sourcePath] into the chosen SAF folder. Returns "OK:<documentUri>|<finalName>" when the
   * file is in the folder (an existing same-name, same-size file counts as already copied) or
   * "ERR:<message>" on failure. Never throws across JNI.
   */
  @Keep
  fun saveFileToTree(treeUriStr: String, sourcePath: String, displayName: String): String {
    return try {
      val src = File(sourcePath)
      if (!src.isFile) return "ERR:Source file not found."
      val treeUri = Uri.parse(treeUriStr)
      val resolver = contentResolver
      val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
      val parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId)
      val baseName = sanitizeFileName(displayName)
      val existing = treeChildren(treeUri)
      val same = existing[baseName]
      if (same != null && same == src.length()) {
        val found = findChildUri(treeUri, baseName)
        if (found != null) return "OK:$found|$baseName"
      }
      var finalName = baseName
      if (existing.containsKey(finalName)) {
        val dot = finalName.lastIndexOf('.')
        val stem = if (dot > 0) finalName.substring(0, dot) else finalName
        val ext = if (dot > 0) finalName.substring(dot) else ""
        var i = 1
        while (i < 1000 && existing.containsKey("$stem ($i)$ext")) i++
        finalName = "$stem ($i)$ext"
      }
      val docUri = DocumentsContract.createDocument(resolver, parentUri, mimeTypeFor(finalName), finalName)
        ?: return "ERR:The chosen folder did not accept a new file."
      try {
        val out = resolver.openOutputStream(docUri, "w") ?: throw RuntimeException("Cannot open the new file for writing.")
        out.use { stream ->
          src.inputStream().use { input -> input.copyTo(stream, 64 * 1024) }
          stream.flush()
        }
      } catch (e: Throwable) {
        try {
          DocumentsContract.deleteDocument(resolver, docUri)
        } catch (_: Throwable) {
        }
        return "ERR:" + (e.message ?: "Could not write the file into the chosen folder.")
      }
      "OK:$docUri|$finalName"
    } catch (e: Throwable) {
      "ERR:" + (e.message ?: "Could not save the file into the chosen folder.")
    }
  }

  /** Forgets the persisted read/write permission for a folder when the user stops using it. */
  @Keep
  fun releaseTreePermission(treeUriStr: String) {
    try {
      contentResolver.releasePersistableUriPermission(
        Uri.parse(treeUriStr),
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      )
    } catch (_: Throwable) {
    }
  }

  /** True on Android 11+ when the user granted "All files access" to Recorder Pro. */
  @Keep
  fun hasAllFilesAccess(): Boolean {
    return try {
      if (android.os.Build.VERSION.SDK_INT < 30) false else Environment.isExternalStorageManager()
    } catch (_: Throwable) {
      false
    }
  }

  /** Opens the system screen where the user grants "All files access" to this app. */
  @Keep
  fun openAllFilesAccessSettings() {
    runOnUiThread {
      try {
        val intent = if (android.os.Build.VERSION.SDK_INT >= 30) {
          Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName"))
        } else {
          Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        }
        startActivity(intent)
      } catch (_: Throwable) {
        try {
          startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        } catch (_: Throwable) {
        }
      }
    }
  }

  /**
   * Absolute filesystem path of a SAF tree URI when the folder lives on this device's shared
   * storage (primary:Documents/Recorder Pro -> /storage/emulated/0/Documents/Recorder Pro).
   * Returns "" for providers that are not local storage.
   */
  @Keep
  fun treeFsPath(treeUriStr: String): String {
    return try {
      val uri = Uri.parse(treeUriStr)
      if (uri.authority != "com.android.externalstorage.documents") return ""
      val docId = DocumentsContract.getTreeDocumentId(uri)
      val idx = docId.indexOf(':')
      if (idx < 0) return ""
      val vol = docId.substring(0, idx)
      val rel = docId.substring(idx + 1).trim('/')
      if (rel.split('/').any { it == ".." }) return ""
      val base = if (vol.equals("primary", true)) {
        Environment.getExternalStorageDirectory().absolutePath
      } else {
        "/storage/$vol"
      }
      val full = if (rel.isEmpty()) base else "$base/$rel"
      if (File(full).isDirectory) full else ""
    } catch (_: Throwable) {
      ""
    }
  }

  /**
   * Opens a library file in another installed app (music player, file manager…) through the
   * app's FileProvider and the system chooser. Returns "" on success or an error message.
   */
  @Keep
  fun openFileWith(path: String): String {
    val file = File(path)
    if (!file.isFile) return "File not found."
    val result = AtomicReference("")
    val latch = CountDownLatch(1)
    runOnUiThread {
      try {
        val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
        val view = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(uri, mimeTypeFor(file.name))
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(view, null))
      } catch (e: Throwable) {
        result.set(e.message ?: "No app is installed that can open this file.")
      } finally {
        latch.countDown()
      }
    }
    try {
      latch.await(4, TimeUnit.SECONDS)
    } catch (_: Throwable) {
    }
    return result.get()
  }

  /** Called from Rust when the folder picker returns; see android.rs. */
  @Keep
  external fun nativeOnMainStoragePicked(uri: String, name: String, path: String, ok: Boolean, error: String)

  private fun scheduleSoftwareLayer() {
    val decor = window.decorView
    decor.post {
      if (softwareLayerApplied) return@post
      val webView = findWebView(decor)
      if (webView != null) {
        webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
        softwareLayerApplied = true
      } else if (attempts++ < 40) {
        retryHandler.postDelayed({ scheduleSoftwareLayer() }, 250)
      }
    }
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) {
        val found = findWebView(view.getChildAt(i))
        if (found != null) return found
      }
    }
    return null
  }

  private fun isEmulator(): Boolean {
    val fingerprint = android.os.Build.FINGERPRINT ?: ""
    val model = android.os.Build.MODEL ?: ""
    val hardware = android.os.Build.HARDWARE ?: ""
    val product = android.os.Build.PRODUCT ?: ""
    return fingerprint.startsWith("generic") ||
      fingerprint.contains("emulator") ||
      model.contains("sdk_gphone") ||
      model.contains("Emulator") ||
      model.contains("Android SDK built for") ||
      hardware.contains("ranchu") ||
      hardware.contains("goldfish") ||
      hardware.contains("qemu") ||
      product.contains("sdk")
  }

  companion object {
    private const val REQUEST_RECORD_AUDIO = 0x5246
    private const val REQUEST_PICK_MAIN_STORAGE = 0x5247

    init {
      // Make sure the Rust library is loaded before any native method is resolved.
      try {
        System.loadLibrary("recpro_lib")
      } catch (_: Throwable) {
      }
    }
  }
}

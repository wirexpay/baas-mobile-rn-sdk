package com.wirexapp.baas.example

import android.os.Build
import android.os.Process
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import kotlin.concurrent.thread

/**
 * Example-only: what the Config screen's "Share log" needs from the native side — the app and device
 * facts for the report's header, and this process's own logcat lines, where the SDK writes its
 * diagnostics (`logging: 'info'` → tag `WirexSdk`). An app may read its OWN logcat output without
 * `READ_LOGS`; nothing from any other process is returned.
 */
class ExampleDiagnosticsModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName(): String = NAME

  @ReactMethod
  fun appInfo(promise: Promise) {
    val context = reactApplicationContext
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    @Suppress("DEPRECATION")
    val build = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode.toString() else info.versionCode.toString()
    promise.resolve(
      Arguments.createMap().apply {
        putString("appId", context.packageName)
        putString("version", info.versionName ?: "")
        putString("build", build)
        putString("model", "${Build.MANUFACTURER} ${Build.MODEL}")
        putString("os", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
      },
    )
  }

  /** The report as a `.txt` file through the app's FileProvider; a long text breaks the share. */
  @ReactMethod
  fun shareLogFile(text: String, promise: Promise) {
    try {
      DiagLogFile.share(reactApplicationContext.currentActivity ?: reactApplicationContext, text, "android-rn")
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("share_failed", "the log file could not be shared", e)
    }
  }

  @ReactMethod
  fun nativeLog(promise: Promise) {
    thread(name = "example-diagnostics") {
      try {
        val process = ProcessBuilder("logcat", "-d", "-v", "time", "--pid=${Process.myPid()}")
          .redirectErrorStream(true)
          .start()
        val lines = process.inputStream.bufferedReader().readLines()
        process.waitFor()
        val kept = lines.filter(::isWorthSharing)
        promise.resolve("(${kept.size} SDK / error lines of ${lines.size})\n" + kept.takeLast(MAX_LINES).joinToString("\n"))
      } catch (e: Exception) {
        promise.resolve("native log unavailable: $e")
      }
    }
  }

  /** The SDK's own tags (`Wirex…`), plus every error and crash; the system's chatter is left out. */
  private fun isWorthSharing(line: String): Boolean {
    val level = Regex("""\s([VDIWEF])/""").find(line)?.groupValues?.get(1)
    return line.contains("/Wirex", ignoreCase = true) || level == "E" || level == "F"
  }

  private companion object {
    const val NAME = "ExampleDiagnostics"
    const val MAX_LINES = 4000
  }
}

/** The log as a `.txt` file in the cache, handed to the share sheet through the app's FileProvider. A long text
 *  as EXTRA_TEXT breaks the share (the binder limit is about 1 MB), and a log can be large. */
object DiagLogFile {
    fun share(context: android.content.Context, text: String, stack: String) {
        val dir = java.io.File(context.cacheDir, "diag").apply { mkdirs() }
        val stamp = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH-mm-ss", java.util.Locale.US).format(java.util.Date())
        val file = java.io.File(dir, "wirex-$stack-log-$stamp.txt").apply { writeText(text) }
        val uri = androidx.core.content.FileProvider.getUriForFile(context, "${context.packageName}.diaglog", file)
        val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(android.content.Intent.EXTRA_SUBJECT, "Wirex SDK example — diagnostic log")
            putExtra(android.content.Intent.EXTRA_STREAM, uri)
            clipData = android.content.ClipData.newRawUri(file.name, uri)
            addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = android.content.Intent.createChooser(send, "Share diagnostic log")
        if (context !is android.app.Activity) chooser.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(chooser)
    }
}

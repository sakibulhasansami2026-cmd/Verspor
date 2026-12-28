package com.vesper.hifi.bridge

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.BatteryManager
import android.os.Build
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Android Studio APK JavascriptInterface exposed as window.VesperAndroidBridge:
 * - Runtime READ_MEDIA_AUDIO / READ_EXTERNAL_STORAGE + POST_NOTIFICATIONS checks & request
 * - Full-device MediaStore.Audio.Media scan across Internal Storage & SD Card
 * - Native AudioManager.GET_DEVICES_OUTPUTS + UsbManager UAC1/UAC2 USB DAC detection
 * - Real HiBy-style Hardware Volume Control (AudioManager STREAM_MUSIC + UAC Feature Unit SET_CUR)
 * - Standalone VesperMediaService native DSP playback queue & state snapshot bridge
 */
class VesperAndroidBridge(
  private val context: Context,
  private val onRequestPermission: () -> Unit,
  private val onUpdateMediaNotification: (JSONObject) -> Unit,
  private val onPlayNativeQueueFull: (
    queueJson: String,
    startIndex: Int,
    startSec: Double,
    speed: Float,
    pureMode: Boolean,
    bandGainsJson: String,
    repeatMode: String,
    shuffle: Boolean,
    fullDspJson: String
  ) -> Boolean,
  private val onControlNativePlayback: (action: String, value: Double, extraJson: String) -> Boolean,
  private val onGetNativeSnapshot: () -> String,
  private val onGetLiveAudioMeter: (extraOffsetMs: Int) -> String = {
    "{\"active\":false,\"rmsL\":0,\"rmsR\":0,\"peakL\":0,\"peakR\":0,\"bass\":0,\"bassPeak\":0,\"vocal\":0,\"outputLatencyMs\":32}"
  },
  private val onRequestUsbPermission: (UsbDevice) -> Unit,
  private val onDownloadAndInstallApk: (apkUrl: String, versionName: String) -> Boolean,
  private val onSetHardwareVolume: (step100: Int, vendorId: Int, productId: Int, exclusive: Boolean) -> Int,
  private val onGetHardwareVolume: () -> Int,
  private val onGetUsbHardwareStatus: () -> String,
  private val onSetVolumeInterceptEnabled: (enabled: Boolean) -> Unit,
  private val onOpenSystemAudioEffects: () -> Boolean,
  private val onGetSystemAudioEffectsInfo: () -> String,
  private val onSavePosterImage: (base64Png: String, fileName: String) -> String,
  private val onSharePosterImage: (base64Png: String, fileName: String, title: String, text: String) -> Boolean,
  private val onSetVolumeLongPressSkipEnabled: (enabled: Boolean) -> Unit,
  private val onSaveLocalBackupFile: (jsonContent: String, fileName: String) -> String,
  private val onSaveAudioClipFile: (base64Wav: String, fileName: String, asRingtone: Boolean) -> String,
  private val onOpenSoundSettings: () -> Boolean,
  private val onSyncSystemBars: (bgHex: String, isLight: Boolean) -> Unit = { _, _ -> },
  private val onFetchHttpsGetAsync: (requestId: String, url: String) -> Unit = { _, _ -> },
  private val onSaveTextDownloadFile: (content: String, fileName: String, subFolder: String, mimeType: String) -> String = { _, _, _, _ -> "{\"ok\":false}" },
  private val onShareTextFile: (content: String, fileName: String, title: String, mimeType: String) -> Boolean = { _, _, _, _ -> false },
  private val onEngagePocketGuardLock: () -> Boolean = { false },
  private val onReleasePocketGuardLock: () -> Unit = {},
  private val onGetPocketGuardLockStatus: () -> String = { "{\"mode\":\"overlay\",\"accessibilityEnabled\":false,\"accessibilityReady\":false,\"accessibilityReconnecting\":false,\"deviceAdminActive\":false,\"supportsFingerprintLock\":false}" },
  private val onOpenFingerprintLockSettings: () -> Boolean = { false },
  private val onLockScreenNowOnly: () -> Boolean = { false },
  private val onIsIgnoringBatteryOptimizations: () -> Boolean = { true },
  private val onRequestIgnoreBatteryOptimizations: () -> Boolean = { false },
  private val onEmbedMetadataInAudioFileAsync: (requestId: String, trackIdOrUri: String, payloadJson: String) -> Unit = { _, _, _ -> },
  private val onRequestBatchMediaWriteAsync: (requestId: String, trackIdsJson: String) -> Unit = { _, _ -> },
  private val onSyncTileState: (JSONObject) -> Unit = {}
) {
  @JavascriptInterface
  fun hasAudioPermission(): Boolean {
    val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      Manifest.permission.READ_MEDIA_AUDIO
    } else {
      Manifest.permission.READ_EXTERNAL_STORAGE
    }
    return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
  }

  @JavascriptInterface
  fun requestAudioPermission(): Boolean {
    if (hasAudioPermission()) return true
    onRequestPermission()
    return false
  }

  @JavascriptInterface
  fun scanAllDeviceAudio(): String {
    val results = JSONArray()
    if (!hasAudioPermission()) return results.toString()

    val projection = arrayOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.Media.TITLE,
      MediaStore.Audio.Media.ARTIST,
      MediaStore.Audio.Media.ALBUM,
      MediaStore.Audio.Media.ALBUM_ID,
      MediaStore.Audio.Media.DURATION,
      MediaStore.Audio.Media.DATA,
      MediaStore.Audio.Media.DISPLAY_NAME,
      MediaStore.Audio.Media.SIZE,
      MediaStore.Audio.Media.TRACK,
      MediaStore.Audio.Media.YEAR,
      MediaStore.Audio.Media.DATE_ADDED,
      MediaStore.Audio.Media.DATE_MODIFIED
    )

    val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
    context.contentResolver.query(
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
      projection,
      selection,
      null,
      "${MediaStore.Audio.Media.DATE_ADDED} DESC, ${MediaStore.Audio.Media._ID} DESC"
    )?.use { cursor ->
      val colId = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
      val colTitle = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
      val colArtist = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
      val colAlbum = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
      val colAlbumId = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
      val colDuration = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
      val colData = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATA)
      val colName = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
      val colSize = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
      val colTrack = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
      val colYear = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR)
      val colDateAdded = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_ADDED)
      val colDateModified = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED)

      while (cursor.moveToNext()) {
        val id = cursor.getLong(colId)
        val path = cursor.getString(colData) ?: continue
        val parent = File(path).parent ?: "/Internal Storage/Music"
        val albumId = cursor.getLong(colAlbumId)
        val rawDurationMs = cursor.getLong(colDuration)
        val fileSizeBytes = cursor.getLong(colSize)
        val dateAddedSec = if (colDateAdded >= 0) cursor.getLong(colDateAdded) else 0L
        val dateModifiedSec = if (colDateModified >= 0) cursor.getLong(colDateModified) else 0L
        val addedAtMs = when {
          dateAddedSec > 0L -> dateAddedSec * 1000L
          dateModifiedSec > 0L -> dateModifiedSec * 1000L
          else -> {
            val lm = File(path).lastModified()
            if (lm > 0L) lm else 0L
          }
        }
        val specs = com.vesper.hifi.media.AudioHeaderProbe.probeFileCached(
          context = context,
          path = path,
          sizeBytes = fileSizeBytes,
          durationMs = rawDurationMs
        )
        val obj = JSONObject()
          .put("id", "ms-$id")
          .put("uri", "https://appassets.androidplatform.net/vesper-media/$id")
          .put("title", cursor.getString(colTitle) ?: "")
          .put("artist", cursor.getString(colArtist) ?: "Unknown Artist")
          .put("album", cursor.getString(colAlbum) ?: "Unknown Album")
          .put("artUri", "https://appassets.androidplatform.net/vesper-art/$albumId")
          .put("durationSec", (rawDurationMs / 1000.0).coerceAtLeast(1.0))
          .put("folderPath", parent)
          .put("fileName", cursor.getString(colName) ?: File(path).name)
          .put("fileSizeBytes", fileSizeBytes)
          .put("sampleRateHz", specs.sampleRateHz)
          .put("bitDepth", specs.bitDepth)
          .put("bitrateKbps", specs.bitrateKbps)
          .put("channels", specs.channels)
          .put("trackNumber", cursor.getInt(colTrack) % 1000)
          .put("year", cursor.getInt(colYear))
          .put("addedAt", addedAtMs)
        results.put(obj)
      }
    }
    return results.toString()
  }

  @JavascriptInterface
  fun getConnectedUsbDacs(): String {
    val results = JSONArray()
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager

    val alsaUsbDevs = audioMgr.getDevices(AudioManager.GET_DEVICES_OUTPUTS).filter { dev ->
      dev.type == AudioDeviceInfo.TYPE_USB_DEVICE || dev.type == AudioDeviceInfo.TYPE_USB_HEADSET
    }
    val usbAudioDevs = usbMgr.deviceList.values.filter { isUsbAudioDevice(it) }

    if (usbAudioDevs.isNotEmpty()) {
      usbAudioDevs.forEach { udev ->
        val prodName = (udev.productName ?: "").trim()
        val matchedAlsa = alsaUsbDevs.firstOrNull { a ->
          val aName = (a.productName?.toString() ?: "").trim()
          prodName.isNotEmpty() && aName.isNotEmpty() &&
            (aName.contains(prodName, ignoreCase = true) || prodName.contains(aName, ignoreCase = true))
        } ?: if (usbAudioDevs.size == 1 && alsaUsbDevs.size == 1) alsaUsbDevs.first() else null
        val maxRate = matchedAlsa?.sampleRates?.maxOrNull() ?: 384000
        results.put(
          JSONObject()
            .put("id", "usb-${udev.vendorId}-${udev.productId}")
            .put("modelName", prodName.ifEmpty { matchedAlsa?.productName?.toString() ?: "USB UAC2 DAC" })
            .put("manufacturer", udev.manufacturerName ?: "USB Audio")
            .put("vendorId", udev.vendorId)
            .put("productId", udev.productId)
            .put("maxSampleRateHz", maxRate)
            .put("connectionType", "USB-C OTG")
            .put("supportsNativeDsd", false)
            .put("supportsDsdDop", false)
            .put("hasHardwareVolume", true)
            .put("hasUsbHostPermission", usbMgr.hasPermission(udev))
        )
      }
      return results.toString()
    }

    alsaUsbDevs.forEach { dev ->
      val rates = dev.sampleRates
      val maxRate = rates.maxOrNull() ?: 192000
      results.put(
        JSONObject()
          .put("id", "android-usb-${dev.id}")
          .put("modelName", dev.productName?.toString() ?: "USB-C Audio DAC")
          .put("maxSampleRateHz", maxRate)
          .put("connectionType", "USB-C OTG")
          .put("supportsNativeDsd", false)
          .put("supportsDsdDop", false)
          .put("hasHardwareVolume", true)
      )
    }
    return results.toString()
  }

  /**
   * HiBy-style USB Hardware Volume Control (locks STREAM_MUSIC to unity when UAC HW volume active).
   */
  @JavascriptInterface
  fun setHardwareVolume(step100: Int, vendorId: Int, productId: Int): Int {
    return onSetHardwareVolume(step100.coerceIn(0, 100), vendorId, productId, true)
  }

  @JavascriptInterface
  fun setHardwareVolumeExclusive(step100: Int, vendorId: Int, productId: Int, exclusive: Boolean): Int {
    return onSetHardwareVolume(step100.coerceIn(0, 100), vendorId, productId, exclusive)
  }

  @JavascriptInterface
  fun getHardwareVolume(): Int {
    return onGetHardwareVolume()
  }

  @JavascriptInterface
  fun getUsbHardwareStatus(): String {
    return onGetUsbHardwareStatus()
  }

  @JavascriptInterface
  fun setVolumeInterceptEnabled(enabled: Boolean) {
    onSetVolumeInterceptEnabled(enabled)
  }

  @JavascriptInterface
  fun requestUsbHardwareAccess(): Boolean {
    val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager
    val audioDev = usbMgr.deviceList.values.firstOrNull { isUsbAudioDevice(it) } ?: return false
    if (usbMgr.hasPermission(audioDev)) return true
    onRequestUsbPermission(audioDev)
    return false
  }

  @JavascriptInterface
  fun playNativeQueue(
    queueJson: String,
    startIndex: Int,
    startSec: Double,
    speed: Float,
    pureMode: Boolean,
    bandGainsJson: String,
    repeatMode: String,
    shuffle: Boolean
  ): Boolean {
    return onPlayNativeQueueFull(
      queueJson,
      startIndex,
      startSec,
      speed,
      pureMode,
      bandGainsJson,
      repeatMode,
      shuffle,
      "{}"
    )
  }

  @JavascriptInterface
  fun playNativeQueueFull(
    queueJson: String,
    startIndex: Int,
    startSec: Double,
    speed: Float,
    pureMode: Boolean,
    bandGainsJson: String,
    repeatMode: String,
    shuffle: Boolean,
    fullDspJson: String
  ): Boolean {
    return onPlayNativeQueueFull(
      queueJson,
      startIndex,
      startSec,
      speed,
      pureMode,
      bandGainsJson,
      repeatMode,
      shuffle,
      fullDspJson
    )
  }

  @JavascriptInterface
  fun controlNativePlayback(action: String, value: Double, extraJson: String): Boolean {
    return onControlNativePlayback(action, value, extraJson)
  }

  @JavascriptInterface
  fun getNativePlaybackSnapshot(): String {
    return onGetNativeSnapshot()
  }

  @JavascriptInterface
  fun getLiveAudioMeter(extraOffsetMs: Int): String {
    return onGetLiveAudioMeter(extraOffsetMs)
  }

  @JavascriptInterface
  fun updateMediaNotification(payloadJson: String) {
    try {
      onUpdateMediaNotification(JSONObject(payloadJson))
    } catch (_: Exception) {
    }
  }

  @JavascriptInterface
  fun getAppVersionInfo(): String {
    return try {
      val pm = context.packageManager
      val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(context.packageName, 0)
      }
      val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        pkgInfo.longVersionCode
      } else {
        @Suppress("DEPRECATION")
        pkgInfo.versionCode.toLong()
      }
      JSONObject()
        .put("versionName", pkgInfo.versionName ?: "1.0.0")
        .put("versionCode", code)
        .put("packageName", context.packageName)
        .toString()
    } catch (_: Exception) {
      JSONObject()
        .put("versionName", "1.0.0")
        .put("versionCode", 1)
        .put("packageName", context.packageName)
        .toString()
    }
  }

  @JavascriptInterface
  fun downloadAndInstallApk(apkUrl: String, versionName: String): Boolean {
    return onDownloadAndInstallApk(apkUrl, versionName)
  }

  @JavascriptInterface
  fun openSystemAudioEffects(): Boolean {
    return onOpenSystemAudioEffects()
  }

  @JavascriptInterface
  fun getSystemAudioEffectsInfo(): String {
    return onGetSystemAudioEffectsInfo()
  }

  @JavascriptInterface
  fun savePosterImage(base64Png: String, fileName: String): String {
    return onSavePosterImage(base64Png, fileName)
  }

  @JavascriptInterface
  fun sharePosterImage(base64Png: String, fileName: String, title: String, text: String): Boolean {
    return onSharePosterImage(base64Png, fileName, title, text)
  }

  @JavascriptInterface
  fun setVolumeLongPressSkipEnabled(enabled: Boolean) {
    onSetVolumeLongPressSkipEnabled(enabled)
  }

  @JavascriptInterface
  fun saveLocalBackupFile(jsonContent: String, fileName: String): String {
    return onSaveLocalBackupFile(jsonContent, fileName)
  }

  @JavascriptInterface
  fun saveAudioClipFile(base64Wav: String, fileName: String, asRingtone: Boolean): String {
    return onSaveAudioClipFile(base64Wav, fileName, asRingtone)
  }

  @JavascriptInterface
  fun openSoundSettings(): Boolean {
    return onOpenSoundSettings()
  }

  @JavascriptInterface
  fun syncSystemBars(bgHex: String, isLight: Boolean) {
    onSyncSystemBars(bgHex, isLight)
  }

  @JavascriptInterface
  fun fetchHttpsGetAsync(requestId: String, url: String) {
    onFetchHttpsGetAsync(requestId, url)
  }

  @JavascriptInterface
  fun saveTextDownloadFile(content: String, fileName: String, subFolder: String, mimeType: String): String {
    return onSaveTextDownloadFile(content, fileName, subFolder, mimeType)
  }

  @JavascriptInterface
  fun shareTextFile(content: String, fileName: String, title: String, mimeType: String): Boolean {
    return onShareTextFile(content, fileName, title, mimeType)
  }

  @JavascriptInterface
  fun engagePocketGuardLock(): Boolean {
    return onEngagePocketGuardLock()
  }

  @JavascriptInterface
  fun releasePocketGuardLock() {
    onReleasePocketGuardLock()
  }

  @JavascriptInterface
  fun getPocketGuardLockStatus(): String {
    return onGetPocketGuardLockStatus()
  }

  @JavascriptInterface
  fun openFingerprintLockSettings(): Boolean {
    return onOpenFingerprintLockSettings()
  }

  @JavascriptInterface
  fun lockScreenNowOnly(): Boolean {
    return onLockScreenNowOnly()
  }

  @JavascriptInterface
  fun isIgnoringBatteryOptimizations(): Boolean {
    return onIsIgnoringBatteryOptimizations()
  }

  @JavascriptInterface
  fun requestIgnoreBatteryOptimizations(): Boolean {
    return onRequestIgnoreBatteryOptimizations()
  }

  @JavascriptInterface
  fun embedMetadataInAudioFileAsync(requestId: String, trackIdOrUri: String, payloadJson: String) {
    onEmbedMetadataInAudioFileAsync(requestId, trackIdOrUri, payloadJson)
  }

  @JavascriptInterface
  fun requestBatchMediaWriteAsync(requestId: String, trackIdsJson: String) {
    onRequestBatchMediaWriteAsync(requestId, trackIdsJson)
  }

  @JavascriptInterface
  fun syncTileState(payloadJson: String) {
    try {
      onSyncTileState(JSONObject(payloadJson))
    } catch (_: Exception) {
    }
  }

  @JavascriptInterface
  fun getDeviceBatteryStatus(): String {
    return try {
      val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
      val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
      val plugged = intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
      val percent = if (level >= 0 && scale > 0) {
        ((level * 100f) / scale.toFloat()).toInt().coerceIn(0, 100)
      } else {
        -1
      }
      val charging =
        status == BatteryManager.BATTERY_STATUS_CHARGING ||
          (status == BatteryManager.BATTERY_STATUS_FULL && plugged > 0) ||
          plugged > 0
      JSONObject()
        .put("percent", percent)
        .put("charging", charging)
        .toString()
    } catch (_: Exception) {
      "{\"percent\":-1,\"charging\":false}"
    }
  }

  private fun isUsbAudioDevice(udev: UsbDevice): Boolean {
    return (0 until udev.interfaceCount).any { idx ->
      udev.getInterface(idx).interfaceClass == UsbConstants.USB_CLASS_AUDIO
    }
  }

  companion object {
    fun dispatchMediaActionScript(action: String, seekSec: Double? = null): String {
      val arg2 = if (seekSec != null) ", $seekSec" else ""
      return "window.__vesperMediaAction && window.__vesperMediaAction('$action'$arg2);"
    }
  }
}

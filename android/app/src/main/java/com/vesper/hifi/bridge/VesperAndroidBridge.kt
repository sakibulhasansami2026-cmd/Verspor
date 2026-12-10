package com.vesper.hifi.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.provider.MediaStore
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.math.roundToInt

/**
 * Android Studio APK JavascriptInterface exposed as window.VesperAndroidBridge:
 * - Runtime READ_MEDIA_AUDIO / READ_EXTERNAL_STORAGE + POST_NOTIFICATIONS checks & request
 * - Full-device MediaStore.Audio.Media scan across Internal Storage & SD Card
 * - Native AudioManager.GET_DEVICES_OUTPUTS + UsbManager UAC1/UAC2 USB DAC detection
 * - Real Hardware Volume Control (AudioManager STREAM_MUSIC + UAC Feature Unit SET_CUR)
 * - Standalone VesperMediaService native playback queue & state snapshot bridge
 */
class VesperAndroidBridge(
  private val context: Context,
  private val onRequestPermission: () -> Unit,
  private val onUpdateMediaNotification: (JSONObject) -> Unit,
  private val onPlayNativeQueue: (
    queueJson: String,
    startIndex: Int,
    startSec: Double,
    speed: Float,
    pureMode: Boolean,
    bandGainsJson: String,
    repeatMode: String,
    shuffle: Boolean
  ) -> Boolean,
  private val onControlNativePlayback: (action: String, value: Double, extraJson: String) -> Boolean,
  private val onGetNativeSnapshot: () -> String,
  private val onRequestUsbPermission: (UsbDevice) -> Unit,
  private val onDownloadAndInstallApk: (apkUrl: String, versionName: String) -> Boolean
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
      MediaStore.Audio.Media.YEAR
    )

    val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
    context.contentResolver.query(
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
      projection,
      selection,
      null,
      "${MediaStore.Audio.Media.DATA} ASC"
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

      while (cursor.moveToNext()) {
        val id = cursor.getLong(colId)
        val path = cursor.getString(colData) ?: continue
        val parent = File(path).parent ?: "/Internal Storage/Music"
        val albumId = cursor.getLong(colAlbumId)
        val obj = JSONObject()
          .put("id", "ms-$id")
          .put("uri", "https://appassets.androidplatform.net/vesper-media/$id")
          .put("title", cursor.getString(colTitle) ?: "")
          .put("artist", cursor.getString(colArtist) ?: "Unknown Artist")
          .put("album", cursor.getString(colAlbum) ?: "Unknown Album")
          .put("artUri", "https://appassets.androidplatform.net/vesper-art/$albumId")
          .put("durationSec", (cursor.getLong(colDuration) / 1000.0).coerceAtLeast(1.0))
          .put("folderPath", parent)
          .put("fileName", cursor.getString(colName) ?: File(path).name)
          .put("fileSizeBytes", cursor.getLong(colSize))
          .put("trackNumber", cursor.getInt(colTrack) % 1000)
          .put("year", cursor.getInt(colYear))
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

    audioMgr.getDevices(AudioManager.GET_DEVICES_OUTPUTS).forEach { dev ->
      if (dev.type == AudioDeviceInfo.TYPE_USB_DEVICE || dev.type == AudioDeviceInfo.TYPE_USB_HEADSET) {
        val rates = dev.sampleRates
        val maxRate = rates.maxOrNull() ?: 192000
        results.put(
          JSONObject()
            .put("id", "android-usb-${dev.id}")
            .put("modelName", dev.productName?.toString() ?: "USB-C Audio DAC")
            .put("maxSampleRateHz", maxRate)
            .put("hasHardwareVolume", true)
        )
      }
    }

    usbMgr.deviceList.values.forEach { udev ->
      if (isUsbAudioDevice(udev)) {
        results.put(
          JSONObject()
            .put("id", "usb-${udev.vendorId}-${udev.productId}")
            .put("modelName", udev.productName ?: "USB UAC2 DAC")
            .put("manufacturer", udev.manufacturerName ?: "USB Audio")
            .put("vendorId", udev.vendorId)
            .put("productId", udev.productId)
            .put("supportsNativeDsd", true)
            .put("supportsDsdDop", true)
            .put("hasHardwareVolume", true)
        )
      }
    }
    return results.toString()
  }

  /**
   * Controls REAL OS/USB Hardware Volume without digital software gain scaling:
   * 1. Sets Android AudioManager STREAM_MUSIC hardware volume (drives USB-C DAC audio mixer)
   * 2. If UsbManager permission is granted, sends USB UAC1/UAC2 Feature Unit SET_CUR volume command
   */
  @JavascriptInterface
  fun setHardwareVolume(step100: Int, vendorId: Int, productId: Int): Int {
    val clamped = step100.coerceIn(0, 100)
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val minVol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      audioMgr.getStreamMinVolume(AudioManager.STREAM_MUSIC)
    } else {
      0
    }
    val maxVol = audioMgr.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    val targetIdx = (minVol + ((clamped / 100.0) * (maxVol - minVol)).roundToInt()).coerceIn(minVol, maxVol)
    try {
      audioMgr.setStreamVolume(AudioManager.STREAM_MUSIC, targetIdx, 0)
    } catch (_: Exception) {
    }

    // Attempt direct USB UAC Feature Unit SET_CUR hardware attenuation if USB host permission is held
    tryUsbUacSetVolume(clamped, vendorId, productId)
    return clamped
  }

  @JavascriptInterface
  fun getHardwareVolume(): Int {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val minVol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      audioMgr.getStreamMinVolume(AudioManager.STREAM_MUSIC)
    } else {
      0
    }
    val maxVol = audioMgr.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    val cur = audioMgr.getStreamVolume(AudioManager.STREAM_MUSIC)
    val span = (maxVol - minVol).coerceAtLeast(1)
    return (((cur - minVol).toDouble() / span.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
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
    return onPlayNativeQueue(queueJson, startIndex, startSec, speed, pureMode, bandGainsJson, repeatMode, shuffle)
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

  private fun isUsbAudioDevice(udev: UsbDevice): Boolean {
    return (0 until udev.interfaceCount).any { idx ->
      udev.getInterface(idx).interfaceClass == UsbConstants.USB_CLASS_AUDIO
    }
  }

  private fun tryUsbUacSetVolume(step100: Int, vendorId: Int, productId: Int) {
    val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager
    val targetDev = usbMgr.deviceList.values.firstOrNull { udev ->
      isUsbAudioDevice(udev) &&
        ((vendorId <= 0 && productId <= 0) || (udev.vendorId == vendorId && udev.productId == productId))
    } ?: return

    if (!usbMgr.hasPermission(targetDev)) return
    val conn = usbMgr.openDevice(targetDev) ?: return
    try {
      val controlIface = (0 until targetDev.interfaceCount)
        .map { targetDev.getInterface(it) }
        .firstOrNull { it.interfaceClass == UsbConstants.USB_CLASS_AUDIO && it.interfaceSubclass == 1 }
        ?: return

      val descriptors = conn.rawDescriptors ?: return
      val featureUnitIds = extractUacFeatureUnitIds(descriptors)
      if (featureUnitIds.isEmpty()) return

      // Map 0..100 to UAC1/2 gain in 1/256 dB (-60 dB .. 0 dB)
      val dbVal = if (step100 <= 0) -128.0 else (-60.0 + (step100 / 100.0) * 60.0)
      val uacFixed = (dbVal * 256.0).roundToInt().coerceIn(-32768, 0)
      val payload = byteArrayOf(
        (uacFixed and 0xFF).toByte(),
        ((uacFixed shr 8) and 0xFF).toByte()
      )

      val ifaceId = controlIface.id
      for (unitId in featureUnitIds) {
        val wIndex = (unitId shl 8) or (ifaceId and 0xFF)
        // SET_CUR (0x01) AudioControl VOLUME_CONTROL (0x02) for Master (ch 0), Left (ch 1), Right (ch 2)
        for (ch in 0..2) {
          conn.controlTransfer(
            0x21,
            0x01,
            (0x02 shl 8) or ch,
            wIndex,
            payload,
            payload.size,
            150
          )
        }
      }
    } catch (_: Exception) {
    } finally {
      try {
        conn.close()
      } catch (_: Exception) {
      }
    }
  }

  private fun extractUacFeatureUnitIds(raw: ByteArray): List<Int> {
    val ids = mutableListOf<Int>()
    var idx = 0
    while (idx + 5 < raw.size) {
      val len = raw[idx].toInt() and 0xFF
      if (len < 3 || idx + len > raw.size) break
      val descType = raw[idx + 1].toInt() and 0xFF
      val subType = raw[idx + 2].toInt() and 0xFF
      // CS_INTERFACE (0x24), FEATURE_UNIT (0x06)
      if (descType == 0x24 && subType == 0x06 && len >= 4) {
        ids.add(raw[idx + 3].toInt() and 0xFF)
      }
      idx += len
    }
    return ids
  }

  companion object {
    fun dispatchMediaActionScript(action: String, seekSec: Double? = null): String {
      val arg2 = if (seekSec != null) ", $seekSec" else ""
      return "window.__vesperMediaAction && window.__vesperMediaAction('$action'$arg2);"
    }
  }
}

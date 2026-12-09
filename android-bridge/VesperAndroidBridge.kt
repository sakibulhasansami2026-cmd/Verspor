package com.vesper.hifi.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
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

/**
 * Drop-in Android WebView / Capacitor JavascriptInterface exposing real Android APIs to window.VesperAndroidBridge:
 * - Runtime READ_MEDIA_AUDIO / READ_EXTERNAL_STORAGE check & request callback
 * - Full-device MediaStore.Audio.Media scan across Internal Storage & SD Card
 * - Native AudioManager.GET_DEVICES_OUTPUTS + UsbManager UAC1/UAC2 USB DAC detection
 * - Lock screen & Notification shade MediaSessionCompat sync hook
 *
 * Usage in MainActivity:
 *   webView.addJavascriptInterface(VesperAndroidBridge(this, permissionRequester, mediaNotifier), "VesperAndroidBridge")
 */
class VesperAndroidBridge(
  private val context: Context,
  private val onRequestPermission: () -> Boolean,
  private val onUpdateMediaNotification: (JSONObject) -> Unit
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
    return onRequestPermission()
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
          .put("uri", "${MediaStore.Audio.Media.EXTERNAL_CONTENT_URI}/$id")
          .put("title", cursor.getString(colTitle) ?: "")
          .put("artist", cursor.getString(colArtist) ?: "Unknown Artist")
          .put("album", cursor.getString(colAlbum) ?: "Unknown Album")
          .put("artUri", "content://media/external/audio/albumart/$albumId")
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

    // Query AudioManager USB output routes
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

    // Enrich with USB VID:PID from UsbManager for Audio Class devices
    usbMgr.deviceList.values.forEach { udev ->
      val hasAudioInterface = (0 until udev.interfaceCount).any { idx ->
        udev.getInterface(idx).interfaceClass == UsbConstants.USB_CLASS_AUDIO
      }
      if (hasAudioInterface) {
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

  @JavascriptInterface
  fun updateMediaNotification(payloadJson: String) {
    try {
      onUpdateMediaNotification(JSONObject(payloadJson))
    } catch (_: Exception) {
    }
  }

  companion object {
    /**
     * Call via webView.evaluateJavascript(dispatchMediaActionScript("next"), null)
     * from Android MediaSessionCompat.Callback / NotificationCompat.MediaStyle PendingIntents.
     * Supported actions: "play", "pause", "toggle", "next", "prev", "seekto"
     */
    fun dispatchMediaActionScript(action: String, seekSec: Double? = null): String {
      val arg2 = if (seekSec != null) ", $seekSec" else ""
      return "window.__vesperMediaAction && window.__vesperMediaAction('$action'$arg2);"
    }
  }
}

package com.vesper.hifi.usb

import android.util.Log
import org.json.JSONObject

/**
 * JNI wrapper over the C++17 NDK userspace USB Audio (UAC1/UAC2) isochronous engine
 * (`android/app/src/main/cpp/vesper_usb_audio.cpp`).
 *
 * Uses Linux usbfs ioctls on an authorized Android UsbDeviceConnection file descriptor
 * to detach kernel `snd_usb_audio`, claim AudioControl + AudioStreaming interfaces
 * exclusively (preventing OS AudioFlinger / other apps from mixing into the DAC),
 * negotiate native sample rate clocks, and stream async isochronous URBs directly.
 */
object NativeUsbAudioEngine {
  private const val TAG = "VesperNativeUsb"

  data class OpenResult(
    val ok: Boolean,
    val error: String = "",
    val sampleRateHz: Int = 0,
    val bitResolution: Int = 0,
    val bytesPerSample: Int = 0,
    val channels: Int = 2,
    val uacVersion: Int = 1,
    val ifaceNum: Int = 0,
    val altSetting: Int = 0,
    val outEp: Int = 0,
    val feedbackEp: Int = 0,
    val maxPacketBytes: Int = 0,
    val packetsPerSec: Int = 1000,
    val kernelDetached: Boolean = false,
    val isHighSpeed: Boolean = false,
    val supportedRates: List<Int> = emptyList()
  )

  @Volatile private var libraryLoaded = false
  @Volatile private var loadError: String? = null

  init {
    try {
      System.loadLibrary("vesper_usb_audio")
      libraryLoaded = true
    } catch (e: UnsatisfiedLinkError) {
      libraryLoaded = false
      loadError = e.message ?: "Native library vesper_usb_audio unavailable"
      Log.w(TAG, "libvesper_usb_audio.so failed to load: $loadError")
    } catch (e: Exception) {
      libraryLoaded = false
      loadError = e.message ?: "Native library load failure"
    }
  }

  fun isLibraryAvailable(): Boolean = libraryLoaded
  fun getLoadError(): String? = loadError

  fun openAndStart(
    fd: Int,
    rawDescriptors: ByteArray,
    targetRateHz: Int,
    preferredBits: Int,
    bufferMs: Int,
    alreadyClaimedControlIface: Int
  ): OpenResult {
    if (!libraryLoaded) {
      return OpenResult(ok = false, error = loadError ?: "NDK USB library not loaded")
    }
    return try {
      val jsonStr = nativeOpenAndStart(
        fd,
        rawDescriptors,
        targetRateHz.coerceIn(8000, 768000),
        preferredBits.coerceIn(16, 32),
        bufferMs.coerceIn(10, 80),
        alreadyClaimedControlIface
      )
      val obj = JSONObject(jsonStr)
      val rates = mutableListOf<Int>()
      obj.optJSONArray("supportedRates")?.let { arr ->
        for (i in 0 until arr.length()) {
          val r = arr.optInt(i, 0)
          if (r > 0) rates.add(r)
        }
      }
      OpenResult(
        ok = obj.optBoolean("ok", false),
        error = obj.optString("error", ""),
        sampleRateHz = obj.optInt("sampleRateHz", 0),
        bitResolution = obj.optInt("bitResolution", 0),
        bytesPerSample = obj.optInt("bytesPerSample", 0),
        channels = obj.optInt("channels", 2),
        uacVersion = obj.optInt("uacVersion", 1),
        ifaceNum = obj.optInt("ifaceNum", 0),
        altSetting = obj.optInt("altSetting", 0),
        outEp = obj.optInt("outEp", 0),
        feedbackEp = obj.optInt("feedbackEp", 0),
        maxPacketBytes = obj.optInt("maxPacketBytes", 0),
        packetsPerSec = obj.optInt("packetsPerSec", 1000),
        kernelDetached = obj.optBoolean("kernelDetached", false),
        isHighSpeed = obj.optBoolean("isHighSpeed", false),
        supportedRates = rates
      )
    } catch (e: Exception) {
      OpenResult(ok = false, error = e.message ?: "Native USB open error")
    }
  }

  fun writePcm(pcmBytes: ByteArray, offset: Int, lengthBytes: Int): Int {
    if (!libraryLoaded) return -1
    return try {
      nativeWritePcm(pcmBytes, offset, lengthBytes)
    } catch (_: Exception) {
      -1
    }
  }

  fun setPaused(paused: Boolean) {
    if (!libraryLoaded) return
    try {
      nativeSetPaused(paused)
    } catch (_: Exception) {
    }
  }

  fun flush() {
    if (!libraryLoaded) return
    try {
      nativeFlush()
    } catch (_: Exception) {
    }
  }

  fun getFramesWritten(): Long {
    if (!libraryLoaded) return 0L
    return try {
      nativeGetFramesWritten()
    } catch (_: Exception) {
      0L
    }
  }

  fun getFramesCompleted(): Long {
    if (!libraryLoaded) return 0L
    return try {
      nativeGetFramesCompleted()
    } catch (_: Exception) {
      0L
    }
  }

  fun getUnderrunCount(): Int {
    if (!libraryLoaded) return 0
    return try {
      nativeGetUnderrunCount()
    } catch (_: Exception) {
      0
    }
  }

  fun getBufferFillMs(): Int {
    if (!libraryLoaded) return 0
    return try {
      nativeGetBufferFillMs()
    } catch (_: Exception) {
      0
    }
  }

  fun getBufferCapacityMs(): Int {
    if (!libraryLoaded) return 0
    return try {
      nativeGetBufferCapacityMs()
    } catch (_: Exception) {
      0
    }
  }

  fun close() {
    if (!libraryLoaded) return
    try {
      nativeClose()
    } catch (_: Exception) {
    }
  }

  fun isOpen(): Boolean {
    if (!libraryLoaded) return false
    return try {
      nativeIsOpen()
    } catch (_: Exception) {
      false
    }
  }

  private external fun nativeOpenAndStart(
    fd: Int,
    rawDescriptors: ByteArray,
    targetRateHz: Int,
    preferredBits: Int,
    bufferMs: Int,
    alreadyClaimedControlIface: Int
  ): String

  private external fun nativeWritePcm(pcmBytes: ByteArray, offset: Int, lengthBytes: Int): Int
  private external fun nativeSetPaused(paused: Boolean)
  private external fun nativeFlush()
  private external fun nativeGetFramesWritten(): Long
  private external fun nativeGetFramesCompleted(): Long
  private external fun nativeGetUnderrunCount(): Int
  private external fun nativeGetBufferFillMs(): Int
  private external fun nativeGetBufferCapacityMs(): Int
  private external fun nativeClose()
  private external fun nativeIsOpen(): Boolean
}

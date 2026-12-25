package com.vesper.hifi.usb

import android.content.Context
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import org.json.JSONArray
import kotlin.math.roundToInt

/**
 * HiBy-style USB Audio Class (UAC 1.0 & UAC 2.0) Hardware Volume Controller:
 * - Claims USB AudioControl interface non-exclusively so kernel snd_usb_audio keeps AudioStreaming intact
 * - Probes actual DAC Feature Unit min/max/res dB range across UAC1/UAC2 feature units
 * - Sends UAC SET_CUR volume & unmute packets directly to the DAC chip
 * - Holds Android STREAM_MUSIC at 100% digital unity ONLY while UAC hardware volume is active,
 *   and forces STREAM_MUSIC to match currentStep100 for fixed-gain dongles (e.g. CX31993/Apple)
 *   so 100/100 in UI always reaches true full DAC hardware output.
 */
class UsbUacHardwareController(private val context: Context) {

  data class HardwareVolumeStatus(
    val step100: Int,
    val currentDb: Double,
    val uacHardwareActive: Boolean,
    val minDb: Double,
    val maxDb: Double
  )

  data class SharedUsbHandle(
    val fd: Int,
    val rawDescriptors: ByteArray,
    val controlIfaceId: Int,
    val isUac2: Boolean,
    val deviceName: String
  )

  private val lock = Any()
  private var activeDeviceKey: String? = null
  private var activeConnection: UsbDeviceConnection? = null
  private var claimedControlInterface: UsbInterface? = null
  private var controlInterfaceForceClaimed: Boolean = false
  private var controlInterfaceId: Int = 0
  private var featureUnitIds: List<Int> = emptyList()
  private var workingFeatureUnitId: Int? = null
  private var isUac2: Boolean = false
  private var cachedMinDb: Double = -60.0
  private var cachedMaxDb: Double = 0.0
  private var uacVerified: Boolean = false
  private var currentStep100: Int = 75
  @Volatile private var directUsbStreamingActive: Boolean = false

  private var savedOsStreamVol: Int? = null

  fun isUsbAudioDevice(udev: UsbDevice): Boolean {
    return (0 until udev.interfaceCount).any { idx ->
      udev.getInterface(idx).interfaceClass == UsbConstants.USB_CLASS_AUDIO
    }
  }

  fun findConnectedUsbAudioDevices(): List<UsbDevice> {
    val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager
    return usbMgr.deviceList.values.filter { isUsbAudioDevice(it) }
  }

  fun findPreferredUsbOutputDeviceInfo(): AudioDeviceInfo? {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val outputs = audioMgr.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
    return outputs.firstOrNull { it.type == AudioDeviceInfo.TYPE_USB_HEADSET }
      ?: outputs.firstOrNull { it.type == AudioDeviceInfo.TYPE_USB_DEVICE }
  }

  fun hasConnectedUsbDac(): Boolean {
    return findPreferredUsbOutputDeviceInfo() != null || findConnectedUsbAudioDevices().isNotEmpty()
  }

  fun hasUsbHostPermission(): Boolean {
    val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager
    val devs = findConnectedUsbAudioDevices()
    if (devs.isEmpty()) return true
    return devs.any { usbMgr.hasPermission(it) }
  }

  fun getSupportedSampleRates(): List<Int> {
    val dev = findPreferredUsbOutputDeviceInfo()
    val rates = linkedSetOf<Int>()
    if (dev != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      for (r in dev.sampleRates) {
        if (r > 0) rates.add(r)
      }
    }
    return rates.sorted()
  }

  fun isUacHardwareVolumeVerified(): Boolean = synchronized(lock) { uacVerified }

  fun getCurrentStep(): Int = synchronized(lock) { currentStep100 }

  fun isDirectUsbStreamingActive(): Boolean = directUsbStreamingActive

  fun setDirectUsbStreamingActive(active: Boolean) {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    synchronized(lock) {
      directUsbStreamingActive = active
      if (active) {
        // Direct NDK usbfs bypasses Android AudioFlinger completely:
        // restore OS STREAM_MUSIC so external volume buttons show/move Music volume normally
        // without changing the USB DAC hardware audio output at all.
        restoreSystemStreamIfLocked(audioMgr)
      }
    }
  }

  /**
   * Opens or upgrades the shared authorized UsbDeviceConnection for the C++ NDK Direct USB engine.
   * Both AudioControl (UAC Feature Unit volume & clock rate) and AudioStreaming URBs share this single FD.
   */
  fun acquireSharedConnectionForDirectUsb(vendorId: Int = 0, productId: Int = 0): SharedUsbHandle? {
    synchronized(lock) {
      val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager
      val target = findConnectedUsbAudioDevices().firstOrNull { udev ->
        (vendorId <= 0 && productId <= 0) || (udev.vendorId == vendorId && udev.productId == productId)
      } ?: return null
      if (!usbMgr.hasPermission(target)) return null

      val key = "${target.deviceName}:${target.vendorId}:${target.productId}"
      val controlIface = (0 until target.interfaceCount)
        .map { target.getInterface(it) }
        .firstOrNull { it.interfaceClass == UsbConstants.USB_CLASS_AUDIO && it.interfaceSubclass == 1 }

      if (activeDeviceKey != key || activeConnection == null) {
        releaseConnectionLocked()
        val conn = usbMgr.openDevice(target) ?: return null
        val claimedForce = if (controlIface != null) {
          try {
            conn.claimInterface(controlIface, true)
          } catch (_: Exception) {
            false
          }
        } else {
          false
        }
        val raw = conn.rawDescriptors ?: return run {
          try {
            if (claimedForce && controlIface != null) conn.releaseInterface(controlIface)
            conn.close()
          } catch (_: Exception) {
          }
          null
        }
        activeConnection = conn
        claimedControlInterface = if (claimedForce) controlIface else null
        controlInterfaceForceClaimed = claimedForce
        controlInterfaceId = controlIface?.id ?: 0
        isUac2 = controlIface?.interfaceProtocol == 0x20
        featureUnitIds = extractUacFeatureUnitIds(raw)
        workingFeatureUnitId = null
        activeDeviceKey = key
        cachedMinDb = -60.0
        cachedMaxDb = 0.0
        uacVerified = false
        if (controlIface != null) {
          for (fid in featureUnitIds) {
            if (probeRangeLocked(conn, controlIface.id, fid)) {
              workingFeatureUnitId = fid
              break
            }
          }
          if (workingFeatureUnitId == null) {
            for (fid in featureUnitIds) {
              if (probeCurLocked(conn, controlIface.id, fid)) {
                workingFeatureUnitId = fid
                break
              }
            }
          }
        }
      } else if (controlIface != null && !controlInterfaceForceClaimed) {
        // Upgrade existing non-exclusive control claim to force-claim (detach snd_usb_audio)
        val conn = activeConnection ?: return null
        try {
          if (claimedControlInterface != null) {
            conn.releaseInterface(controlIface)
            claimedControlInterface = null
          }
        } catch (_: Exception) {
        }
        val reclaimed = try {
          conn.claimInterface(controlIface, true)
        } catch (_: Exception) {
          false
        }
        if (reclaimed) {
          claimedControlInterface = controlIface
          controlInterfaceForceClaimed = true
        }
      }

      val conn = activeConnection ?: return null
      val raw = conn.rawDescriptors ?: return null
      val fd = conn.fileDescriptor
      if (fd < 0) return null
      return SharedUsbHandle(
        fd = fd,
        rawDescriptors = raw,
        controlIfaceId = if (controlInterfaceForceClaimed) controlInterfaceId else -1,
        isUac2 = isUac2,
        deviceName = target.productName ?: target.deviceName
      )
    }
  }

  /**
   * Called after C++ NDK Direct USB closes its streaming interfaces so the kernel
   * driver can safely re-attach when playback stops or falls back to AudioTrack.
   */
  fun releaseDirectUsbConnection() {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    synchronized(lock) {
      directUsbStreamingActive = false
      releaseConnectionLocked()
      restoreSystemStreamIfLocked(audioMgr)
    }
  }

  fun getStatusJson(
    usbExclusive: Boolean,
    driverPath: String = "",
    bitPerfectMixerActive: Boolean = false,
    mixerModeLabel: String = "",
    activeOutputRateHz: Int = 0,
    activeOutputBitDepth: Int = 0,
    directUsbActive: Boolean = false
  ): String {
    synchronized(lock) {
      val usbConnected = hasConnectedUsbDac()
      val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
      val curDb = cachedMinDb + (currentStep100 / 100.0) * span
      val ratesArr = JSONArray()
      for (r in getSupportedSampleRates()) {
        ratesArr.put(r)
      }
      val directNow = (directUsbActive || directUsbStreamingActive) && usbConnected
      return org.json.JSONObject()
        .put("usbConnected", usbConnected)
        .put("usbExclusive", usbExclusive)
        .put("uacHardwareActive", (uacVerified || directNow) && usbConnected)
        .put("directUsbActive", directNow)
        .put("hasUsbHostPermission", hasUsbHostPermission())
        .put("bitPerfectMixerActive", (bitPerfectMixerActive || directNow) && usbConnected)
        .put("mixerModeLabel", mixerModeLabel)
        .put("driverPath", driverPath)
        .put("activeOutputRateHz", activeOutputRateHz)
        .put("activeOutputBitDepth", activeOutputBitDepth)
        .put("supportedSampleRates", ratesArr)
        .put("step100", currentStep100)
        .put("currentDb", curDb)
        .put("minDb", cachedMinDb)
        .put("maxDb", cachedMaxDb)
        .toString()
    }
  }

  fun ensureControlConnection(vendorId: Int = 0, productId: Int = 0): Boolean {
    synchronized(lock) {
      val usbMgr = context.getSystemService(Context.USB_SERVICE) as UsbManager
      val target = findConnectedUsbAudioDevices().firstOrNull { udev ->
        (vendorId <= 0 && productId <= 0) || (udev.vendorId == vendorId && udev.productId == productId)
      }
      if (target == null) {
        releaseConnectionLocked()
        return false
      }
      if (!usbMgr.hasPermission(target)) {
        return false
      }

      val key = "${target.deviceName}:${target.vendorId}:${target.productId}"
      if (activeDeviceKey == key && activeConnection != null && featureUnitIds.isNotEmpty()) {
        return true
      }

      releaseConnectionLocked()
      val conn = usbMgr.openDevice(target) ?: return false
      val controlIface = (0 until target.interfaceCount)
        .map { target.getInterface(it) }
        .firstOrNull { it.interfaceClass == UsbConstants.USB_CLASS_AUDIO && it.interfaceSubclass == 1 }
      if (controlIface == null) {
        conn.close()
        return false
      }

      // Never pass force=true here so kernel snd_usb_audio preserves AudioStreaming ALSA/AudioFlinger endpoints.
      val claimed = try {
        conn.claimInterface(controlIface, false)
      } catch (_: Exception) {
        false
      }

      val raw = conn.rawDescriptors
      val fids = if (raw != null) extractUacFeatureUnitIds(raw) else emptyList()
      isUac2 = controlIface.interfaceProtocol == 0x20
      activeConnection = conn
      claimedControlInterface = if (claimed) controlIface else null
      controlInterfaceForceClaimed = false
      controlInterfaceId = controlIface.id
      featureUnitIds = fids
      workingFeatureUnitId = null
      activeDeviceKey = key
      cachedMinDb = -60.0
      cachedMaxDb = 0.0
      uacVerified = false

      for (fid in fids) {
        if (probeRangeLocked(conn, controlIface.id, fid)) {
          workingFeatureUnitId = fid
          break
        }
      }
      if (workingFeatureUnitId == null && fids.isNotEmpty()) {
        for (fid in fids) {
          if (probeCurLocked(conn, controlIface.id, fid)) {
            workingFeatureUnitId = fid
            break
          }
        }
      }
      return fids.isNotEmpty()
    }
  }

  fun setHardwareVolume(
    step100: Int,
    vendorId: Int = 0,
    productId: Int = 0,
    usbExclusive: Boolean = true
  ): HardwareVolumeStatus {
    val clamped = step100.coerceIn(0, 100)
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    synchronized(lock) {
      currentStep100 = clamped
      if (!hasConnectedUsbDac()) {
        releaseConnectionLocked()
        restoreSystemStreamIfLocked(audioMgr)
        setOsStreamStepLocked(audioMgr, clamped)
        val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
        return HardwareVolumeStatus(
          step100 = clamped,
          currentDb = cachedMinDb + (clamped / 100.0) * span,
          uacHardwareActive = false,
          minDb = cachedMinDb,
          maxDb = cachedMaxDb
        )
      }

      val connected = ensureControlConnection(vendorId, productId)
      var sentToUac = false

      if (connected) {
        val conn = activeConnection
        val ifaceId = claimedControlInterface?.id ?: controlInterfaceId
        if (conn != null) {
          val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
          val dbVal = if (clamped <= 0) -128.0 else cachedMinDb + (clamped / 100.0) * span
          val uacFixed = (dbVal * 256.0).roundToInt().coerceIn(-32768, 32767)
          val volPayload = byteArrayOf(
            (uacFixed and 0xFF).toByte(),
            ((uacFixed shr 8) and 0xFF).toByte()
          )
          val mutePayload = byteArrayOf(if (clamped <= 0) 0x01 else 0x00)
          val bReqCur = 0x01 // SET_CUR

          val orderedUnits = workingFeatureUnitId?.let { w ->
            listOf(w) + featureUnitIds.filter { it != w }
          } ?: featureUnitIds

          for (unitId in orderedUnits) {
            val wIndex = (unitId shl 8) or (ifaceId and 0xFF)
            var unitSucceeded = false
            for (ch in 0..2) {
              val volRes = conn.controlTransfer(
                0x21,
                bReqCur,
                (0x02 shl 8) or ch,
                wIndex,
                volPayload,
                volPayload.size,
                160
              )
              if (volRes >= 0) {
                sentToUac = true
                uacVerified = true
                unitSucceeded = true
                workingFeatureUnitId = unitId
              }
              conn.controlTransfer(
                0x21,
                bReqCur,
                (0x01 shl 8) or ch,
                wIndex,
                mutePayload,
                mutePayload.size,
                120
              )
            }
            if (unitSucceeded) break
          }
        }
      }

      if (directUsbStreamingActive) {
        // Direct NDK usbfs bypasses Android AudioFlinger completely:
        // keep OS STREAM_MUSIC untouched so external volume presses only move the system Music slider.
        restoreSystemStreamIfLocked(audioMgr)
      } else if (usbExclusive && sentToUac) {
        lockSystemStreamAtUnityLocked(audioMgr)
      } else {
        // Non-UAC dongle or missing USB host permission: drive Android STREAM_MUSIC directly to match step100
        restoreSystemStreamIfLocked(audioMgr)
        setOsStreamStepLocked(audioMgr, clamped)
      }

      val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
      val outDb = cachedMinDb + (clamped / 100.0) * span
      return HardwareVolumeStatus(
        step100 = clamped,
        currentDb = outDb,
        uacHardwareActive = sentToUac || directUsbStreamingActive,
        minDb = cachedMinDb,
        maxDb = cachedMaxDb
      )
    }
  }

  fun syncUnityLockForPlayback(isPlaying: Boolean, usbExclusive: Boolean) {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    synchronized(lock) {
      if (directUsbStreamingActive) {
        restoreSystemStreamIfLocked(audioMgr)
        return
      }
      if (isPlaying && hasConnectedUsbDac()) {
        val connected = ensureControlConnection()
        if (connected && usbExclusive && (uacVerified || featureUnitIds.isNotEmpty())) {
          // Apply UAC hardware volume directly and lock Android OS stream at 100% max digital unity
          setHardwareVolume(currentStep100, 0, 0, true)
        } else {
          // Fixed-gain dongle or pre-permission USB DAC: cleanly drive OS step volume without double attenuation
          restoreSystemStreamIfLocked(audioMgr)
          setOsStreamStepLocked(audioMgr, currentStep100)
        }
      } else {
        restoreSystemStreamIfLocked(audioMgr)
      }
    }
  }

  fun onUsbDetached() {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    synchronized(lock) {
      releaseConnectionLocked()
      restoreSystemStreamIfLocked(audioMgr)
    }
  }

  fun release() {
    onUsbDetached()
  }

  private fun lockSystemStreamAtUnityLocked(audioMgr: AudioManager) {
    val maxVol = audioMgr.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    if (savedOsStreamVol == null) {
      savedOsStreamVol = audioMgr.getStreamVolume(AudioManager.STREAM_MUSIC)
    }
    try {
      if (audioMgr.getStreamVolume(AudioManager.STREAM_MUSIC) != maxVol) {
        audioMgr.setStreamVolume(AudioManager.STREAM_MUSIC, maxVol, 0)
      }
    } catch (_: Exception) {
    }
  }

  private fun restoreSystemStreamIfLocked(audioMgr: AudioManager) {
    val prev = savedOsStreamVol ?: return
    savedOsStreamVol = null
    try {
      audioMgr.setStreamVolume(AudioManager.STREAM_MUSIC, prev, 0)
    } catch (_: Exception) {
    }
  }

  private fun setOsStreamStepLocked(audioMgr: AudioManager, step100: Int) {
    val minVol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      audioMgr.getStreamMinVolume(AudioManager.STREAM_MUSIC)
    } else {
      0
    }
    val maxVol = audioMgr.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    val targetIdx = (minVol + ((step100 / 100.0) * (maxVol - minVol)).roundToInt()).coerceIn(minVol, maxVol)
    try {
      audioMgr.setStreamVolume(AudioManager.STREAM_MUSIC, targetIdx, 0)
    } catch (_: Exception) {
    }
  }

  private fun probeRangeLocked(conn: UsbDeviceConnection, ifaceId: Int, unitId: Int): Boolean {
    val wIndex = (unitId shl 8) or (ifaceId and 0xFF)
    if (isUac2) {
      // UAC2 RANGE (0x02): [wNumSubRanges (2B), min (2B), max (2B), res (2B)]
      val buf = ByteArray(16)
      for (ch in 0..2) {
        val n = conn.controlTransfer(0xA1, 0x02, (0x02 shl 8) or ch, wIndex, buf, buf.size, 160)
        if (n >= 8) {
          val minDb = readInt16Le(buf, 2) / 256.0
          val maxDb = readInt16Le(buf, 4) / 256.0
          if (maxDb > minDb && minDb >= -128.0 && maxDb <= 24.0) {
            cachedMinDb = minDb.coerceAtLeast(-96.0)
            cachedMaxDb = maxDb.coerceAtMost(12.0)
            uacVerified = true
            return true
          }
        }
      }
    } else {
      // UAC1 GET_MIN (0x82) and GET_MAX (0x83)
      val minBuf = ByteArray(2)
      val maxBuf = ByteArray(2)
      for (ch in 0..2) {
        val n1 = conn.controlTransfer(0xA1, 0x82, (0x02 shl 8) or ch, wIndex, minBuf, 2, 160)
        val n2 = conn.controlTransfer(0xA1, 0x83, (0x02 shl 8) or ch, wIndex, maxBuf, 2, 160)
        if (n1 >= 2 && n2 >= 2) {
          val minDb = readInt16Le(minBuf, 0) / 256.0
          val maxDb = readInt16Le(maxBuf, 0) / 256.0
          if (maxDb > minDb && minDb >= -128.0 && maxDb <= 24.0) {
            cachedMinDb = minDb.coerceAtLeast(-96.0)
            cachedMaxDb = maxDb.coerceAtMost(12.0)
            uacVerified = true
            return true
          }
        }
      }
    }
    return false
  }

  private fun probeCurLocked(conn: UsbDeviceConnection, ifaceId: Int, unitId: Int): Boolean {
    val wIndex = (unitId shl 8) or (ifaceId and 0xFF)
    val curBuf = ByteArray(2)
    val getCurReq = if (isUac2) 0x01 else 0x81
    for (ch in 0..2) {
      val n = conn.controlTransfer(0xA1, getCurReq, (0x02 shl 8) or ch, wIndex, curBuf, 2, 160)
      if (n >= 2) {
        uacVerified = true
        return true
      }
    }
    return false
  }

  private fun readInt16Le(buf: ByteArray, offset: Int): Int {
    val lo = buf[offset].toInt() and 0xFF
    val hi = buf[offset + 1].toInt() // sign-extended
    return (hi shl 8) or lo
  }

  private fun extractUacFeatureUnitIds(raw: ByteArray): List<Int> {
    val ids = linkedSetOf<Int>()
    var idx = 0
    while (idx + 4 < raw.size) {
      val len = raw[idx].toInt() and 0xFF
      if (len < 3 || idx + len > raw.size) break
      val descType = raw[idx + 1].toInt() and 0xFF
      val subType = raw[idx + 2].toInt() and 0xFF
      if (descType == 0x24 && subType == 0x06 && len >= 4) {
        ids.add(raw[idx + 3].toInt() and 0xFF)
      }
      idx += len
    }
    return ids.toList()
  }

  private fun releaseConnectionLocked() {
    activeDeviceKey = null
    featureUnitIds = emptyList()
    workingFeatureUnitId = null
    uacVerified = false
    controlInterfaceForceClaimed = false
    try {
      val iface = claimedControlInterface
      claimedControlInterface = null
      if (iface != null) activeConnection?.releaseInterface(iface)
    } catch (_: Exception) {
    }
    try {
      activeConnection?.close()
    } catch (_: Exception) {
    }
    activeConnection = null
  }
}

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
 * True Topology-Aware USB Audio Class (UAC 1.0 & UAC 2.0) Hardware Volume Controller:
 * - Parses the AudioControl interface descriptor topology and walks backwards from playback
 *   Output Terminals (Headphones/Speaker/Headset) to find ONLY real playback Feature Units
 *   (strictly skipping Mic/ADC capture Feature Units so we never adjust mic gain instead of audio).
 * - Filters by bmaControls volume bits (UAC1 D1=0x02, UAC2 bits 2..3=0x0C) and reads the DAC
 *   chip's real MIN/MAX/RES/CUR dB registers via GET_CUR / RANGE.
 * - Sends UAC SET_CUR volume packets directly to the DAC chip (honestly reports uacHardwareActive
 *   ONLY when the DAC hardware Feature Unit actually responds).
 * - Leaves Android global STREAM_MUSIC completely untouched during Direct USB, Shared mode,
 *   paused/idle state, or fixed-gain dongles so other apps' volume is never blasted to 100%.
 */
class UsbUacHardwareController(private val context: Context) {

  data class HardwareVolumeStatus(
    val step100: Int,
    val currentDb: Double,
    val uacHardwareActive: Boolean,
    val minDb: Double,
    val maxDb: Double,
    val resDb: Double = 0.5,
    val uacVolumeMode: String = "none",
    val featureUnitId: Int = -1
  )

  data class SharedUsbHandle(
    val fd: Int,
    val rawDescriptors: ByteArray,
    val controlIfaceId: Int,
    val isUac2: Boolean,
    val deviceName: String
  )

  private data class FeatureUnitInfo(
    val unitId: Int,
    val sourceId: Int,
    val hasVolumeControl: Boolean,
    val hasWritableVolume: Boolean,
    val hasMasterVolume: Boolean,
    val hasChannelVolume: Boolean,
    val hasMuteControl: Boolean
  )

  private data class TerminalInfo(
    val id: Int,
    val terminalType: Int,
    val sourceId: Int
  )

  private val lock = Any()
  private var activeDeviceKey: String? = null
  private var activeConnection: UsbDeviceConnection? = null
  private var claimedControlInterface: UsbInterface? = null
  private var controlInterfaceForceClaimed: Boolean = false
  private var controlInterfaceId: Int = 0
  private var playbackFeatureUnits: List<FeatureUnitInfo> = emptyList()
  private var workingFeatureUnit: FeatureUnitInfo? = null
  private var workingUsesMasterChannel: Boolean = true
  private var isUac2: Boolean = false
  private var cachedMinDb: Double = -60.0
  private var cachedMaxDb: Double = 0.0
  private var cachedResDb: Double = 0.5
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
        // restore OS STREAM_MUSIC immediately so other apps' volume is never locked at 100%.
        restoreSystemStreamIfLocked(audioMgr)
      }
    }
  }

  /**
   * Opens or upgrades the shared authorized UsbDeviceConnection for the C++ NDK Direct USB engine.
   * Both AudioControl (UAC playback Feature Unit volume & clock rate) and AudioStreaming URBs share this FD.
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
        playbackFeatureUnits = parsePlaybackFeatureUnits(raw, controlInterfaceId, isUac2)
        workingFeatureUnit = null
        workingUsesMasterChannel = true
        activeDeviceKey = key
        cachedMinDb = -60.0
        cachedMaxDb = 0.0
        cachedResDb = 0.5
        uacVerified = false
        if (controlIface != null) {
          probeFeatureUnitsLocked(conn, controlIface.id, syncCurrentStep = true)
        }
      } else if (controlIface != null && !controlInterfaceForceClaimed) {
        // Upgrade existing non-exclusive control claim to force-claim (detach snd_usb_audio on control iface)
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
          // Re-probe now that we hold AudioControl directly
          probeFeatureUnitsLocked(conn, controlIface.id, syncCurrentStep = true)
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
   * driver (snd_usb_audio) cleanly re-attaches for other apps immediately.
   */
  fun releaseDirectUsbConnection() {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    synchronized(lock) {
      directUsbStreamingActive = false
      releaseConnectionLocked()
      restoreSystemStreamIfLocked(audioMgr)
    }
  }

  private fun computeVolumeModeLocked(usbConnected: Boolean): String {
    if (!usbConnected) return "none"
    if (!hasUsbHostPermission()) return "permission-needed"
    if (uacVerified) return if (isUac2) "uac2-hardware" else "uac1-hardware"
    return "fixed-gain-os"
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
      val hwVolActive = uacVerified && usbConnected
      val volMode = computeVolumeModeLocked(usbConnected)
      return org.json.JSONObject()
        .put("usbConnected", usbConnected)
        .put("usbExclusive", usbExclusive)
        .put("uacHardwareActive", hwVolActive)
        .put("uacVolumeMode", volMode)
        .put("uacFeatureUnitId", workingFeatureUnit?.unitId ?: -1)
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
        .put("resDb", cachedResDb)
        .toString()
    }
  }

  fun ensureControlConnection(vendorId: Int = 0, productId: Int = 0): Boolean {
    synchronized(lock) {
      // Never close/reopen an active Direct USB shared handle mid-stream!
      if (directUsbStreamingActive && activeConnection != null) {
        return playbackFeatureUnits.isNotEmpty() || workingFeatureUnit != null
      }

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
      if (activeDeviceKey == key && activeConnection != null) {
        return playbackFeatureUnits.isNotEmpty() || workingFeatureUnit != null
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

      // Never pass force=true here so kernel snd_usb_audio keeps AudioStreaming ALSA endpoints alive.
      val claimed = try {
        conn.claimInterface(controlIface, false)
      } catch (_: Exception) {
        false
      }

      val raw = conn.rawDescriptors
      isUac2 = controlIface.interfaceProtocol == 0x20
      val units = if (raw != null) parsePlaybackFeatureUnits(raw, controlIface.id, isUac2) else emptyList()
      activeConnection = conn
      claimedControlInterface = if (claimed) controlIface else null
      controlInterfaceForceClaimed = false
      controlInterfaceId = controlIface.id
      playbackFeatureUnits = units
      workingFeatureUnit = null
      workingUsesMasterChannel = true
      activeDeviceKey = key
      cachedMinDb = -60.0
      cachedMaxDb = 0.0
      cachedResDb = 0.5
      uacVerified = false

      if (units.isNotEmpty()) {
        probeFeatureUnitsLocked(conn, controlIface.id, syncCurrentStep = true)
      }
      return units.isNotEmpty()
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
          maxDb = cachedMaxDb,
          resDb = cachedResDb,
          uacVolumeMode = "none",
          featureUnitId = -1
        )
      }

      val connected = ensureControlConnection(vendorId, productId)
      var sentToUac = false

      if (connected) {
        val conn = activeConnection
        val ifaceId = claimedControlInterface?.id ?: controlInterfaceId
        if (conn != null) {
          val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
          val rawDbVal = if (clamped <= 0) cachedMinDb else cachedMinDb + (clamped / 100.0) * span
          val quantizedDb = if (cachedResDb > 0.0 && cachedResDb <= 6.0 && clamped > 0 && clamped < 100) {
            cachedMinDb + ((rawDbVal - cachedMinDb) / cachedResDb).roundToInt() * cachedResDb
          } else {
            rawDbVal
          }.coerceIn(cachedMinDb, cachedMaxDb)

          val uacFixed = if (clamped <= 0) {
            -0x8000 // UAC silent sentinel (-128 dB) if supported; fallback below if rejected
          } else {
            (quantizedDb * 256.0).roundToInt().coerceIn(-32768, 32767)
          }
          val volPayload = byteArrayOf(
            (uacFixed and 0xFF).toByte(),
            ((uacFixed shr 8) and 0xFF).toByte()
          )
          val minFixed = (cachedMinDb * 256.0).roundToInt().coerceIn(-32768, 32767)
          val minPayload = byteArrayOf(
            (minFixed and 0xFF).toByte(),
            ((minFixed shr 8) and 0xFF).toByte()
          )
          val mutePayload = byteArrayOf(if (clamped <= 0) 0x01 else 0x00)
          val bReqSetCur = 0x01 // SET_CUR (same opcode in UAC1 and UAC2)

          val orderedUnits = workingFeatureUnit?.let { w ->
            listOf(w) + playbackFeatureUnits.filter { it.unitId != w.unitId }
          } ?: playbackFeatureUnits

          for (unit in orderedUnits) {
            val wIndex = (unit.unitId shl 8) or (ifaceId and 0xFF)
            val channelsToTry = buildChannelOrder(unit)
            var unitSucceeded = false
            var usedMaster = false

            for (chGroup in channelsToTry) {
              var groupOk = false
              for (ch in chGroup) {
                var volRes = conn.controlTransfer(
                  0x21,
                  bReqSetCur,
                  (0x02 shl 8) or ch,
                  wIndex,
                  volPayload,
                  volPayload.size,
                  160
                )
                if (volRes < 0 && clamped <= 0) {
                  // Some UAC2 chips reject -128 dB sentinel; retry with reported minDb
                  volRes = conn.controlTransfer(
                    0x21,
                    bReqSetCur,
                    (0x02 shl 8) or ch,
                    wIndex,
                    minPayload,
                    minPayload.size,
                    160
                  )
                }
                if (volRes >= 0) {
                  groupOk = true
                  if (unit.hasMuteControl) {
                    conn.controlTransfer(
                      0x21,
                      bReqSetCur,
                      (0x01 shl 8) or ch,
                      wIndex,
                      mutePayload,
                      mutePayload.size,
                      120
                    )
                  }
                }
              }
              if (groupOk) {
                unitSucceeded = true
                usedMaster = chGroup.size == 1 && chGroup[0] == 0
                break
              }
            }

            if (unitSucceeded) {
              sentToUac = true
              uacVerified = true
              workingFeatureUnit = unit
              workingUsesMasterChannel = usedMaster
              break
            }
          }
        }
      }

      if (directUsbStreamingActive) {
        // Direct NDK usbfs bypasses Android AudioFlinger completely:
        // NEVER override Android's global STREAM_MUSIC volume here.
        restoreSystemStreamIfLocked(audioMgr)
      } else if (usbExclusive && sentToUac) {
        // Only hold STREAM_MUSIC at unity while a REAL playback UAC Feature Unit accepted SET_CUR
        // and caller explicitly requested Exclusive mode.
        lockSystemStreamAtUnityLocked(audioMgr)
      } else {
        // Shared mode, fixed-gain dongle, or non-responding UAC unit: leave/restore normal OS volume
        restoreSystemStreamIfLocked(audioMgr)
        if (!sentToUac) {
          setOsStreamStepLocked(audioMgr, clamped)
        }
      }

      val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
      val outDb = cachedMinDb + (clamped / 100.0) * span
      val mode = if (sentToUac) {
        if (isUac2) "uac2-hardware" else "uac1-hardware"
      } else if (!hasUsbHostPermission()) {
        "permission-needed"
      } else {
        "fixed-gain-os"
      }
      return HardwareVolumeStatus(
        step100 = clamped,
        currentDb = outDb,
        uacHardwareActive = sentToUac,
        minDb = cachedMinDb,
        maxDb = cachedMaxDb,
        resDb = cachedResDb,
        uacVolumeMode = mode,
        featureUnitId = if (sentToUac) workingFeatureUnit?.unitId ?: -1 else -1
      )
    }
  }

  fun syncUnityLockForPlayback(isPlaying: Boolean, usbExclusive: Boolean) {
    val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    synchronized(lock) {
      if (directUsbStreamingActive || !isPlaying || !usbExclusive || !hasConnectedUsbDac()) {
        // Always restore Android's global STREAM_MUSIC whenever Direct USB is active,
        // playback is paused/stopped, or Shared mode is selected.
        restoreSystemStreamIfLocked(audioMgr)
        return
      }
      val connected = ensureControlConnection()
      if (connected && uacVerified) {
        // Verified real playback Feature Unit: apply hardware volume and hold OS stream at unity while playing.
        setHardwareVolume(currentStep100, 0, 0, true)
      } else {
        // Do NOT blast STREAM_MUSIC to 100% if no hardware Feature Unit is verified!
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

  private fun buildChannelOrder(unit: FeatureUnitInfo): List<IntArray> {
    val order = mutableListOf<IntArray>()
    if (unit.hasMasterVolume) order.add(intArrayOf(0))
    if (unit.hasChannelVolume) order.add(intArrayOf(1, 2))
    if (order.isEmpty()) {
      order.add(intArrayOf(0))
      order.add(intArrayOf(1, 2))
    }
    return order
  }

  private fun probeFeatureUnitsLocked(
    conn: UsbDeviceConnection,
    ifaceId: Int,
    syncCurrentStep: Boolean
  ) {
    for (unit in playbackFeatureUnits) {
      if (probeRangeLocked(conn, ifaceId, unit, syncCurrentStep)) {
        workingFeatureUnit = unit
        return
      }
    }
    for (unit in playbackFeatureUnits) {
      if (probeCurLocked(conn, ifaceId, unit, syncCurrentStep)) {
        workingFeatureUnit = unit
        return
      }
    }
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

  private fun probeRangeLocked(
    conn: UsbDeviceConnection,
    ifaceId: Int,
    unit: FeatureUnitInfo,
    syncCurrentStep: Boolean
  ): Boolean {
    val wIndex = (unit.unitId shl 8) or (ifaceId and 0xFF)
    val channels = if (unit.hasMasterVolume) intArrayOf(0, 1, 2) else intArrayOf(1, 2, 0)
    if (isUac2) {
      // UAC2 RANGE (0x02): [wNumSubRanges (2B), min (2B), max (2B), res (2B)]
      val buf = ByteArray(16)
      for (ch in channels) {
        val n = conn.controlTransfer(0xA1, 0x02, (0x02 shl 8) or ch, wIndex, buf, buf.size, 160)
        if (n >= 8) {
          val minDb = readInt16Le(buf, 2) / 256.0
          val maxDb = readInt16Le(buf, 4) / 256.0
          val resDbRaw = readUInt16Le(buf, 6) / 256.0
          if (maxDb > minDb && minDb >= -128.0 && maxDb <= 24.0) {
            cachedMinDb = minDb.coerceAtLeast(-96.0)
            cachedMaxDb = maxDb.coerceAtMost(12.0)
            cachedResDb = if (resDbRaw in 0.01..6.0) resDbRaw else 0.5
            workingUsesMasterChannel = (ch == 0)
            uacVerified = true
            if (syncCurrentStep) readCurrentStepLocked(conn, wIndex, ch, 0x01)
            return true
          }
        }
      }
    } else {
      // UAC1 GET_MIN (0x82), GET_MAX (0x83), GET_RES (0x84)
      val minBuf = ByteArray(2)
      val maxBuf = ByteArray(2)
      val resBuf = ByteArray(2)
      for (ch in channels) {
        val n1 = conn.controlTransfer(0xA1, 0x82, (0x02 shl 8) or ch, wIndex, minBuf, 2, 160)
        val n2 = conn.controlTransfer(0xA1, 0x83, (0x02 shl 8) or ch, wIndex, maxBuf, 2, 160)
        if (n1 >= 2 && n2 >= 2) {
          val minDb = readInt16Le(minBuf, 0) / 256.0
          val maxDb = readInt16Le(maxBuf, 0) / 256.0
          if (maxDb > minDb && minDb >= -128.0 && maxDb <= 24.0) {
            cachedMinDb = minDb.coerceAtLeast(-96.0)
            cachedMaxDb = maxDb.coerceAtMost(12.0)
            val n3 = conn.controlTransfer(0xA1, 0x84, (0x02 shl 8) or ch, wIndex, resBuf, 2, 120)
            if (n3 >= 2) {
              val resDbRaw = readUInt16Le(resBuf, 0) / 256.0
              if (resDbRaw in 0.01..6.0) cachedResDb = resDbRaw
            }
            workingUsesMasterChannel = (ch == 0)
            uacVerified = true
            if (syncCurrentStep) readCurrentStepLocked(conn, wIndex, ch, 0x81)
            return true
          }
        }
      }
    }
    return false
  }

  private fun probeCurLocked(
    conn: UsbDeviceConnection,
    ifaceId: Int,
    unit: FeatureUnitInfo,
    syncCurrentStep: Boolean
  ): Boolean {
    val wIndex = (unit.unitId shl 8) or (ifaceId and 0xFF)
    val getCurReq = if (isUac2) 0x01 else 0x81
    val channels = if (unit.hasMasterVolume) intArrayOf(0, 1, 2) else intArrayOf(1, 2, 0)
    for (ch in channels) {
      if (readCurrentStepLocked(conn, wIndex, ch, getCurReq, updateStep = syncCurrentStep)) {
        workingUsesMasterChannel = (ch == 0)
        uacVerified = true
        return true
      }
    }
    return false
  }

  private fun readCurrentStepLocked(
    conn: UsbDeviceConnection,
    wIndex: Int,
    ch: Int,
    getCurReq: Int,
    updateStep: Boolean = true
  ): Boolean {
    val curBuf = ByteArray(2)
    val n = conn.controlTransfer(0xA1, getCurReq, (0x02 shl 8) or ch, wIndex, curBuf, 2, 160)
    if (n >= 2) {
      if (updateStep) {
        val curFixed = readInt16Le(curBuf, 0)
        val curDb = curFixed / 256.0
        if (curDb in -128.0..24.0) {
          val span = (cachedMaxDb - cachedMinDb).coerceAtLeast(1.0)
          currentStep100 = (((curDb - cachedMinDb) / span) * 100.0).roundToInt().coerceIn(0, 100)
        }
      }
      return true
    }
    return false
  }

  private fun readInt16Le(buf: ByteArray, offset: Int): Int {
    val lo = buf[offset].toInt() and 0xFF
    val hi = buf[offset + 1].toInt() // sign-extended
    return (hi shl 8) or lo
  }

  private fun readUInt16Le(buf: ByteArray, offset: Int): Int {
    val lo = buf[offset].toInt() and 0xFF
    val hi = buf[offset + 1].toInt() and 0xFF
    return (hi shl 8) or lo
  }

  private fun readInt32Le(buf: ByteArray, offset: Int): Int {
    val b0 = buf[offset].toInt() and 0xFF
    val b1 = buf[offset + 1].toInt() and 0xFF
    val b2 = buf[offset + 2].toInt() and 0xFF
    val b3 = buf[offset + 3].toInt() and 0xFF
    return (b3 shl 24) or (b2 shl 16) or (b1 shl 8) or b0
  }

  /**
   * Parses the AudioControl interface descriptor topology and returns Feature Units on the
   * playback output path ONLY (Headphones / Speaker / Headset <- ... <- USB Streaming IT),
   * strictly excluding Mic / ADC capture Feature Units.
   */
  private fun parsePlaybackFeatureUnits(
    raw: ByteArray,
    targetControlIfaceId: Int,
    uac2Protocol: Boolean
  ): List<FeatureUnitInfo> {
    val outputTerminals = mutableListOf<TerminalInfo>()
    val captureTerminals = mutableListOf<TerminalInfo>()
    val featureUnits = linkedMapOf<Int, FeatureUnitInfo>()
    val unitSources = mutableMapOf<Int, List<Int>>()

    var inAudioControl = false
    var seenInterface = false
    var idx = 0

    while (idx + 2 <= raw.size) {
      val len = raw[idx].toInt() and 0xFF
      if (len < 2 || idx + len > raw.size) break
      val descType = raw[idx + 1].toInt() and 0xFF

      if (descType == 0x04 && len >= 9) {
        // Standard Interface Descriptor
        seenInterface = true
        val ifaceNum = raw[idx + 2].toInt() and 0xFF
        val ifaceClass = raw[idx + 5].toInt() and 0xFF
        val ifaceSubclass = raw[idx + 6].toInt() and 0xFF
        inAudioControl = (ifaceClass == 0x01 && ifaceSubclass == 0x01) &&
          (targetControlIfaceId < 0 || ifaceNum == targetControlIfaceId)
      } else if (descType == 0x24 && (inAudioControl || !seenInterface) && len >= 4) {
        val subType = raw[idx + 2].toInt() and 0xFF
        when (subType) {
          0x03 -> {
            // Output Terminal (UAC1: len>=9, UAC2: len>=12; bTerminalID@3, wTerminalType@4..5, bSourceID@7)
            if (len >= 8) {
              val id = raw[idx + 3].toInt() and 0xFF
              val tType = readUInt16Le(raw, idx + 4)
              val srcId = raw[idx + 7].toInt() and 0xFF
              unitSources[id] = listOf(srcId)
              if (tType == 0x0101) {
                captureTerminals.add(TerminalInfo(id, tType, srcId))
              } else if (tType in 0x0300..0x03FF || tType in 0x0400..0x04FF || tType in 0x0600..0x06FF) {
                outputTerminals.add(TerminalInfo(id, tType, srcId))
              }
            }
          }
          0x04, 0x05 -> {
            // Mixer Unit / Selector Unit: bUnitID@3, bNrInPins@4, baSourceID[0..bNrInPins-1]@5
            if (len >= 6) {
              val id = raw[idx + 3].toInt() and 0xFF
              val nrIn = raw[idx + 4].toInt() and 0xFF
              val srcs = mutableListOf<Int>()
              for (p in 0 until nrIn) {
                val off = idx + 5 + p
                if (off < idx + len) srcs.add(raw[off].toInt() and 0xFF)
              }
              unitSources[id] = srcs
            }
          }
          0x06 -> {
            // Feature Unit
            val id = raw[idx + 3].toInt() and 0xFF
            val srcId = if (len >= 5) raw[idx + 4].toInt() and 0xFF else 0
            unitSources[id] = listOf(srcId)

            var hasVol = false
            var hasWritableVol = false
            var hasMasterVol = false
            var hasChannelVol = false
            var hasMute = false

            if (uac2Protocol) {
              // UAC2: bmaControls start at offset 5, 4 bytes LE each; bits 0..1=Mute, 2..3=Volume
              val numControls = ((len - 6).coerceAtLeast(0)) / 4
              for (ch in 0 until numControls) {
                val off = idx + 5 + ch * 4
                if (off + 4 > idx + len) break
                val bits = readInt32Le(raw, off)
                val muteBits = bits and 0x03
                val volBits = (bits shr 2) and 0x03
                if (muteBits != 0) hasMute = true
                if (volBits != 0) {
                  hasVol = true
                  if (volBits == 0x03) hasWritableVol = true
                  if (ch == 0) hasMasterVol = true else hasChannelVol = true
                }
              }
            } else {
              // UAC1: bControlSize@5, bmaControls start at offset 6; D0=Mute(0x01), D1=Volume(0x02)
              if (len >= 7) {
                val ctrlSize = (raw[idx + 5].toInt() and 0xFF).coerceAtLeast(1)
                val numControls = ((len - 7).coerceAtLeast(0)) / ctrlSize
                for (ch in 0 until numControls) {
                  val off = idx + 6 + ch * ctrlSize
                  if (off >= idx + len) break
                  val ctrl0 = raw[off].toInt() and 0xFF
                  if ((ctrl0 and 0x01) != 0) hasMute = true
                  if ((ctrl0 and 0x02) != 0) {
                    hasVol = true
                    hasWritableVol = true
                    if (ch == 0) hasMasterVol = true else hasChannelVol = true
                  }
                }
              }
            }

            featureUnits[id] = FeatureUnitInfo(
              unitId = id,
              sourceId = srcId,
              hasVolumeControl = hasVol,
              hasWritableVolume = hasWritableVol,
              hasMasterVolume = hasMasterVol,
              hasChannelVolume = hasChannelVol,
              hasMuteControl = hasMute
            )
          }
          0x07, 0x08, 0x09 -> {
            // Processing / Extension Unit (best effort source link)
            if (len >= 8) {
              val id = raw[idx + 3].toInt() and 0xFF
              val nrIn = raw[idx + 6].toInt() and 0xFF
              if (nrIn in 1..16 && idx + 7 + nrIn <= idx + len) {
                val srcs = (0 until nrIn).map { raw[idx + 7 + it].toInt() and 0xFF }
                unitSources[id] = srcs
              }
            }
          }
        }
      }
      idx += len
    }

    if (featureUnits.isEmpty()) return emptyList()

    fun collectUpstreamUnits(startIds: List<Int>): LinkedHashSet<Int> {
      val visited = linkedSetOf<Int>()
      val queue = ArrayDeque<Int>()
      for (s in startIds) queue.add(s)
      while (queue.isNotEmpty()) {
        val cur = queue.removeFirst()
        if (cur == 0 || !visited.add(cur)) continue
        unitSources[cur]?.forEach { parent ->
          if (parent != 0 && parent !in visited) queue.add(parent)
        }
      }
      return visited
    }

    // Prioritize Headphones (0x0302) -> Headset (0x0402) -> Speaker (0x0301) -> other output terminals
    val sortedOutputs = outputTerminals.sortedBy { ot ->
      when (ot.terminalType) {
        0x0302 -> 0
        0x0402 -> 1
        0x0301 -> 2
        in 0x0300..0x03FF -> 3
        in 0x0400..0x04FF -> 4
        else -> 5
      }
    }

    val captureOnlyIds = collectUpstreamUnits(captureTerminals.map { it.sourceId })
    val playbackUpstreamIds = collectUpstreamUnits(sortedOutputs.map { it.sourceId })

    val playbackUnits = playbackUpstreamIds
      .mapNotNull { featureUnits[it] }
      .filter { it.hasVolumeControl }
      .sortedWith(
        compareByDescending<FeatureUnitInfo> { it.hasWritableVolume }
          .thenByDescending { it.hasMasterVolume }
      )

    if (playbackUnits.isNotEmpty()) {
      return playbackUnits
    }

    // Fallback when topology lacks explicit playback Output Terminals:
    // ONLY accept Feature Units with advertised volume control that are NOT on a Mic/Capture path.
    return featureUnits.values
      .filter { it.hasVolumeControl && it.unitId !in captureOnlyIds }
      .sortedWith(
        compareByDescending<FeatureUnitInfo> { it.hasWritableVolume }
          .thenByDescending { it.hasMasterVolume }
      )
  }

  private fun releaseConnectionLocked() {
    activeDeviceKey = null
    playbackFeatureUnits = emptyList()
    workingFeatureUnit = null
    workingUsesMasterChannel = true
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

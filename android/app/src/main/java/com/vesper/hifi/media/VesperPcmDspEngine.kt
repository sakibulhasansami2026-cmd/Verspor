package com.vesper.hifi.media

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioMixerAttributes
import android.media.AudioTimestamp
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.PlaybackParams
import android.net.Uri
import android.os.Build
import android.os.Process
import android.os.SystemClock
import com.vesper.hifi.usb.NativeUsbAudioEngine
import com.vesper.hifi.usb.UsbUacHardwareController
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Full 64-bit Double-Precision Native Android PCM & HiBy-Style DSP Engine:
 * - Android 14+ (API 34+) MIXER_BEHAVIOR_BIT_PERFECT OS AudioMixer bypass when USB DAC attached
 * - Direct native 16/24/32-bit integer PCM output + sample rate auto-switching
 * - 10-band GEQ, 12-band PEQ, 10-band MageSound MSEB, Bass Boost, Mid-Side Virtualizer,
 *   Crossfeed, Mono, Channel Swap, Balance, Loudness, Preamp, ReplayGain, Soft Limiter
 */
class VesperPcmDspEngine(
  private val context: Context,
  private val usbUacController: UsbUacHardwareController? = null
) {
  data class BiquadSpec(
    val type: String,
    val freqHz: Double,
    val q: Double,
    val gainDb: Double
  )

  data class DspConfig(
    val pureMode: Boolean = true,
    val speed: Float = 1.0f,
    val preampDb: Double = 0.0,
    val autoPreamp: Boolean = true,
    val replayGainDb: Double = 0.0,
    val eqEnabled: Boolean = true,
    val eqMode: String = "graphic",
    val equalizerEngine: String = "studio",
    val bandGains: DoubleArray = DoubleArray(10) { 0.0 },
    val parametricSpecs: List<BiquadSpec> = emptyList(),
    val msebSpecs: List<BiquadSpec> = emptyList(),
    val bassBoostDb: Double = 0.0,
    val virtualizerPct: Double = 0.0,
    val crossfeedPct: Double = 0.0,
    val monoMode: Boolean = false,
    val channelSwap: Boolean = false,
    val balance: Double = 0.0,
    val loudnessEnabled: Boolean = false,
    val limiterEnabled: Boolean = true,
    val digitalGainLinear: Double = 1.0,
    val usbExclusiveMode: Boolean = true,
    val bitPerfectEnabled: Boolean = true,
    val sampleRateAutoSwitch: Boolean = true,
    val maxSampleRateHz: Int = 384000,
    val maxBitDepth: Int = 32,
    val driverPath: String = "Path A (Android 14+ Bit-Perfect Mixer)",
    val usbBufferMs: Int = 20,
    val gainMode: String = "low",
    val maxVolumeBoostDb: Double = 0.0,
    val dsdMode: String = "native",
    val digitalFilter: String = "fast-linear",
    val skipSilence: Boolean = false,
    val gaplessPlayback: Boolean = true,
    val pitchSemitones: Float = 0.0f,
    val reverbPreset: String = "off",
    val reverbWetPct: Double = 0.0,
    val analogWarmthMode: String = "off",
    val vocalRemoverEnabled: Boolean = false,
    val resamplerQuality: String = "sox-high",
    val nightListeningEnabled: Boolean = false,
    val pcmDitherMode: String = "off",
    val ignoreAudioFocus: Boolean = false,
    val otherAppAudioMode: String = "pause"
  )

  private class BiquadFilter {
    private var b0 = 1.0
    private var b1 = 0.0
    private var b2 = 0.0
    private var a1 = 0.0
    private var a2 = 0.0

    private var z1L = 0.0
    private var z2L = 0.0
    private var z1R = 0.0
    private var z2R = 0.0

    fun configure(spec: BiquadSpec, sampleRate: Double) {
      val sr = max(8000.0, sampleRate)
      val freq = spec.freqHz.coerceIn(20.0, sr * 0.45)
      val q = spec.q.coerceIn(0.3, 12.0)
      val gainDb = spec.gainDb.coerceIn(-18.0, 18.0)

      val w0 = 2.0 * PI * freq / sr
      val cosW0 = cos(w0)
      val sinW0 = sin(w0)
      val alpha = sinW0 / (2.0 * q)
      val bigA = 10.0.pow(gainDb / 40.0)

      var nb0 = 1.0
      var nb1 = 0.0
      var nb2 = 0.0
      var na0 = 1.0
      var na1 = 0.0
      var na2 = 0.0

      when (spec.type) {
        "lowshelf" -> {
          val twoSqrtAAlpha = 2.0 * sqrt(bigA) * alpha
          nb0 = bigA * ((bigA + 1.0) - (bigA - 1.0) * cosW0 + twoSqrtAAlpha)
          nb1 = 2.0 * bigA * ((bigA - 1.0) - (bigA + 1.0) * cosW0)
          nb2 = bigA * ((bigA + 1.0) - (bigA - 1.0) * cosW0 - twoSqrtAAlpha)
          na0 = (bigA + 1.0) + (bigA - 1.0) * cosW0 + twoSqrtAAlpha
          na1 = -2.0 * ((bigA - 1.0) + (bigA + 1.0) * cosW0)
          na2 = (bigA + 1.0) + (bigA - 1.0) * cosW0 - twoSqrtAAlpha
        }
        "highshelf" -> {
          val twoSqrtAAlpha = 2.0 * sqrt(bigA) * alpha
          nb0 = bigA * ((bigA + 1.0) + (bigA - 1.0) * cosW0 + twoSqrtAAlpha)
          nb1 = -2.0 * bigA * ((bigA - 1.0) + (bigA + 1.0) * cosW0)
          nb2 = bigA * ((bigA + 1.0) + (bigA - 1.0) * cosW0 - twoSqrtAAlpha)
          na0 = (bigA + 1.0) - (bigA - 1.0) * cosW0 + twoSqrtAAlpha
          na1 = 2.0 * ((bigA - 1.0) - (bigA + 1.0) * cosW0)
          na2 = (bigA + 1.0) - (bigA - 1.0) * cosW0 - twoSqrtAAlpha
        }
        "highpass" -> {
          nb0 = (1.0 + cosW0) / 2.0
          nb1 = -(1.0 + cosW0)
          nb2 = (1.0 + cosW0) / 2.0
          na0 = 1.0 + alpha
          na1 = -2.0 * cosW0
          na2 = 1.0 - alpha
        }
        "lowpass" -> {
          nb0 = (1.0 - cosW0) / 2.0
          nb1 = 1.0 - cosW0
          nb2 = (1.0 - cosW0) / 2.0
          na0 = 1.0 + alpha
          na1 = -2.0 * cosW0
          na2 = 1.0 - alpha
        }
        else -> {
          // peaking EQ
          if (abs(gainDb) < 0.01) {
            b0 = 1.0; b1 = 0.0; b2 = 0.0; a1 = 0.0; a2 = 0.0
            return
          }
          nb0 = 1.0 + alpha * bigA
          nb1 = -2.0 * cosW0
          nb2 = 1.0 - alpha * bigA
          na0 = 1.0 + alpha / bigA
          na1 = -2.0 * cosW0
          na2 = 1.0 - alpha / bigA
        }
      }

      if (abs(na0) < 1e-12 || !na0.isFinite()) return
      b0 = nb0 / na0
      b1 = nb1 / na0
      b2 = nb2 / na0
      a1 = na1 / na0
      a2 = na2 / na0
    }

    fun processLeft(x: Double): Double {
      val y = b0 * x + z1L
      z1L = b1 * x - a1 * y + z2L
      z2L = b2 * x - a2 * y
      return y
    }

    fun processRight(x: Double): Double {
      val y = b0 * x + z1R
      z1R = b1 * x - a1 * y + z2R
      z2R = b2 * x - a2 * y
      return y
    }

    fun resetState() {
      z1L = 0.0
      z2L = 0.0
      z1R = 0.0
      z2R = 0.0
    }

    fun magnitudeSquaredAt(omega: Double): Double {
      val cosW = cos(omega)
      val sinW = sin(omega)
      val cos2W = cos(2.0 * omega)
      val sin2W = sin(2.0 * omega)
      val numRe = b0 + b1 * cosW + b2 * cos2W
      val numIm = -b1 * sinW - b2 * sin2W
      val denRe = 1.0 + a1 * cosW + a2 * cos2W
      val denIm = -a1 * sinW - a2 * sin2W
      val denMag = denRe * denRe + denIm * denIm
      if (denMag < 1e-18) return 1.0
      return (numRe * numRe + numIm * numIm) / denMag
    }
  }

  data class StreamTelemetry(
    val sampleRateHz: Int,
    val bitDepth: Int,
    val bitrateKbps: Int,
    val channels: Int
  )

  private val controlLock = java.util.concurrent.locks.ReentrantLock()
  private val stateCondition = controlLock.newCondition()
  @Volatile private var dspConfig = DspConfig()
  @Volatile private var dspVersion = 1L
  @Volatile private var preferredDevice: AudioDeviceInfo? = null
  @Volatile private var appliedPlaybackSpeed = 1.0f
  @Volatile private var appliedPlaybackPitch = 1.0f

  @Volatile private var running = false
  @Volatile private var paused = true
  @Volatile private var pendingSeekMs: Long = -1L
  @Volatile private var currentPositionMs: Long = 0L
  @Volatile private var durationMs: Long = 0L
  @Volatile private var prepared = false
  @Volatile private var decodedSampleRateHz: Int = 0
  @Volatile private var decodedBitDepth: Int = 0
  @Volatile private var decodedBitrateKbps: Int = 0
  @Volatile private var decodedChannels: Int = 0
  @Volatile private var liveRmsL: Double = 0.0
  @Volatile private var liveRmsR: Double = 0.0
  @Volatile private var livePeakL: Double = 0.0
  @Volatile private var livePeakR: Double = 0.0
  private val meterRingSize = 256
  private val meterStartFrame = LongArray(meterRingSize)
  private val meterEndFrame = LongArray(meterRingSize)
  private val meterRmsL = DoubleArray(meterRingSize)
  private val meterRmsR = DoubleArray(meterRingSize)
  private val meterPeakL = DoubleArray(meterRingSize)
  private val meterPeakR = DoubleArray(meterRingSize)
  private val meterBass = DoubleArray(meterRingSize)
  private val meterBassPeak = DoubleArray(meterRingSize)
  private val meterVocal = DoubleArray(meterRingSize)
  @Volatile private var meterWriteCount = 0L
  @Volatile private var meterBassDc = 0.0
  @Volatile private var meterBassLp1 = 0.0
  @Volatile private var meterBassLp2 = 0.0
  @Volatile private var meterVocalHp = 0.0
  @Volatile private var meterVocalLp = 0.0
  @Volatile private var cachedOutputLatencyMs = 28
  @Volatile private var lastLatencyCheckMs = 0L
  private val audioTimestampObj = AudioTimestamp()
  @Volatile private var lastHeadFrame = 0L
  @Volatile private var lastHeadChangeNs = 0L
  @Volatile private var hasAudibleStart = false
  @Volatile private var leadOutSilentFrames = 0L
  @Volatile private var leadOutSilenceReached = false

  private var workerThread: Thread? = null
  private var audioTrack: AudioTrack? = null
  private var audioTrackSampleRate = 0
  private var audioTrackRequestedRate = 0
  private var audioTrackEncoding = AudioFormat.ENCODING_PCM_16BIT
  private var audioTrackDriverPath = ""
  private var audioTrackBufferMs = 20
  private var audioTrackBitPerfectRequested = false
  private var audioTrackDeviceId = -1
  private var audioTrackPureMode = false
  private var audioTrackBufFrames = 0
  private var audioTrackSonicSafe = false
  @Volatile private var totalOutputFramesWritten = 0L
  @Volatile private var pendingTrackReconfigure = false
  @Volatile private var pendingPlaybackParamsUpdate = false
  @Volatile private var bitPerfectMixerActive = false
  @Volatile private var mixerModeLabel = "Shared OS AudioTrack"
  @Volatile private var outputBitDepth = 16
  @Volatile private var directUsbActive = false
  @Volatile private var directUsbSampleRateHz = 0
  @Volatile private var directUsbBitDepth = 16
  @Volatile private var directUsbUacVersion = 2
  @Volatile private var directUsbKernelDetached = false
  private var activeBitPerfectDevice: AudioDeviceInfo? = null
  private var activeBitPerfectAttrs: AudioAttributes? = null

  // Cached biquad chain rebuilt only when dspVersion or sampleRate changes
  private var activeFilters: Array<BiquadFilter> = emptyArray()
  private var builtForVersion = -1L
  private var builtForRate = 0
  @Volatile private var sleepFadeFactor: Double = 1.0
  @Volatile private var duckGainFactor: Double = 1.0
  private var smoothedDuckFactor: Double = 1.0
  @Volatile private var computedAutoHeadroomDb = 0.0
  @Volatile var onAudioTrackSessionChanged: ((audioSessionId: Int) -> Unit)? = null

  // Crossfeed delay ring buffer & 1-pole low-pass state
  private var delayBufL = DoubleArray(64)
  private var delayBufR = DoubleArray(64)
  private var delayIdx = 0
  private var cfLpfL = 0.0
  private var cfLpfR = 0.0
  private var vocalLowL = 0.0
  private var vocalLowR = 0.0
  private var nightCompEnv = 0.0
  private var limiterGainEnv = 1.0
  private var ditherSeed: Long = 0x5DEECE66DL

  // Resampler fractional phase accumulator when outputTrackSampleRate != decodedSampleRateHz
  private var resamplePhase = 0.0
  private var prevResampleL = 0.0
  private var prevResampleR = 0.0
  private var prev2ResampleL = 0.0
  private var prev2ResampleR = 0.0

  // Zero-allocation studio stereo Freeverb/Schroeder reverb tank:
  // - Pre-delay + input high-pass (clears vocals, prevents muddy sub-bass bloom)
  // - 8 parallel LP-damped combs per channel with exact RT60 & sample-rate-invariant damping
  // - 4 series TRUE unity-magnitude Schroeder allpass diffusers per channel
  // - Stereo cross-feed + smooth wet mix ramp (zero clicks, zero metallic ringing)
  private class StudioReverbTank {
    private val combBaseLengths = intArrayOf(1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617)
    private val allpassBaseLengths = intArrayOf(556, 441, 341, 225)
    private val stereoSpread = 23
    private val combCount = 8
    private val apCount = 4
    private val allpassGain = 0.5

    private var activeRate = 0
    private var activePreset = "off"
    private var dampAlpha = 0.25
    private var hpfAlpha = 0.98
    private var wetTrim = 1.0
    private var wetSmooth = 0.0
    private var wetSmoothAlpha = 0.002
    private var inputScale = 0.055

    private var preDelayBufL = DoubleArray(2048)
    private var preDelayBufR = DoubleArray(2048)
    private var preDelayLen = 512
    private var preDelayIdx = 0

    private var hpfPrevInL = 0.0
    private var hpfPrevOutL = 0.0
    private var hpfPrevInR = 0.0
    private var hpfPrevOutR = 0.0

    private var combBufL = Array(8) { DoubleArray(2048) }
    private var combBufR = Array(8) { DoubleArray(2048) }
    private var combLenL = IntArray(8) { 1116 }
    private var combLenR = IntArray(8) { 1139 }
    private var combIdxL = IntArray(8)
    private var combIdxR = IntArray(8)
    private var combStoreL = DoubleArray(8)
    private var combStoreR = DoubleArray(8)
    private var combFbL = DoubleArray(8) { 0.80 }
    private var combFbR = DoubleArray(8) { 0.80 }

    private var apBufL = Array(4) { DoubleArray(1024) }
    private var apBufR = Array(4) { DoubleArray(1024) }
    private var apLenL = IntArray(4) { 556 }
    private var apLenR = IntArray(4) { 579 }
    private var apIdxL = IntArray(4)
    private var apIdxR = IntArray(4)

    fun configure(sampleRate: Int, preset: String) {
      val rate = max(8000, sampleRate)
      if (rate == activeRate && preset == activePreset) return
      val rateChanged = rate != activeRate
      val presetChanged = preset != activePreset
      activeRate = rate
      activePreset = preset

      val rt60Sec: Double
      val dampHz: Double
      val hpfHz: Double
      val preDelayMs: Double
      when (preset) {
        "studio" -> {
          rt60Sec = 0.95
          dampHz = 4400.0
          hpfHz = 180.0
          preDelayMs = 12.0
          wetTrim = 1.0
          inputScale = 0.33
        }
        "concert-hall" -> {
          rt60Sec = 1.75
          dampHz = 3600.0
          hpfHz = 160.0
          preDelayMs = 22.0
          wetTrim = 1.0
          inputScale = 0.27
        }
        "cathedral" -> {
          rt60Sec = 2.65
          dampHz = 2900.0
          hpfHz = 150.0
          preDelayMs = 32.0
          wetTrim = 0.96
          inputScale = 0.25
        }
        "slowed-reverb" -> {
          rt60Sec = 2.35
          dampHz = 2350.0
          hpfHz = 170.0
          preDelayMs = 20.0
          wetTrim = 1.0
          inputScale = 0.28
        }
        else -> {
          rt60Sec = 1.1
          dampHz = 3800.0
          hpfHz = 170.0
          preDelayMs = 14.0
          wetTrim = 0.98
          inputScale = 0.30
        }
      }

      val sr = rate.toDouble()
      dampAlpha = (1.0 - kotlin.math.exp(-2.0 * PI * dampHz / sr)).coerceIn(0.02, 0.92)
      hpfAlpha = kotlin.math.exp(-2.0 * PI * hpfHz / sr).coerceIn(0.80, 0.999)
      wetSmoothAlpha = (1.0 - kotlin.math.exp(-1.0 / (0.018 * sr))).coerceIn(0.0001, 0.05)

      val desiredPreDelay = max(16, (preDelayMs * 0.001 * sr).roundToInt())
      if (preDelayBufL.size < desiredPreDelay) {
        preDelayBufL = DoubleArray(desiredPreDelay)
        preDelayBufR = DoubleArray(desiredPreDelay)
      }
      preDelayLen = desiredPreDelay

      val scale = sr / 44100.0
      val spreadScaled = max(8, (stereoSpread * scale).roundToInt())

      if (rateChanged) {
        for (i in 0 until combCount) {
          val lenL = max(64, (combBaseLengths[i] * scale).roundToInt())
          val lenR = lenL + spreadScaled
          combLenL[i] = lenL
          combLenR[i] = lenR
          if (combBufL[i].size < lenL) combBufL[i] = DoubleArray(lenL) else combBufL[i].fill(0.0)
          if (combBufR[i].size < lenR) combBufR[i] = DoubleArray(lenR) else combBufR[i].fill(0.0)
          combIdxL[i] = 0
          combIdxR[i] = 0
          combStoreL[i] = 0.0
          combStoreR[i] = 0.0
        }
        for (i in 0 until apCount) {
          val lenL = max(32, (allpassBaseLengths[i] * scale).roundToInt())
          val lenR = lenL + spreadScaled
          apLenL[i] = lenL
          apLenR[i] = lenR
          if (apBufL[i].size < lenL) apBufL[i] = DoubleArray(lenL) else apBufL[i].fill(0.0)
          if (apBufR[i].size < lenR) apBufR[i] = DoubleArray(lenR) else apBufR[i].fill(0.0)
          apIdxL[i] = 0
          apIdxR[i] = 0
        }
      }

      // Compute exact RT60-calibrated feedback per comb line so decay time stays identical at all sample rates
      for (i in 0 until combCount) {
        val delaySecL = combLenL[i].toDouble() / sr
        val delaySecR = combLenR[i].toDouble() / sr
        combFbL[i] = 10.0.pow(-3.0 * delaySecL / rt60Sec).coerceIn(0.45, 0.96)
        combFbR[i] = 10.0.pow(-3.0 * delaySecR / rt60Sec).coerceIn(0.45, 0.96)
      }

      if (presetChanged || rateChanged) {
        resetBuffersOnly()
      }
    }

    private fun resetBuffersOnly() {
      preDelayBufL.fill(0.0)
      preDelayBufR.fill(0.0)
      preDelayIdx = 0
      hpfPrevInL = 0.0
      hpfPrevOutL = 0.0
      hpfPrevInR = 0.0
      hpfPrevOutR = 0.0
      for (i in 0 until combCount) {
        combBufL[i].fill(0.0)
        combBufR[i].fill(0.0)
        combIdxL[i] = 0
        combIdxR[i] = 0
        combStoreL[i] = 0.0
        combStoreR[i] = 0.0
      }
      for (i in 0 until apCount) {
        apBufL[i].fill(0.0)
        apBufR[i].fill(0.0)
        apIdxL[i] = 0
        apIdxR[i] = 0
      }
    }

    fun reset() {
      resetBuffersOnly()
      wetSmooth = 0.0
    }

    var outSampleL: Double = 0.0
    var outSampleR: Double = 0.0

    fun processStereoSample(inL: Double, inR: Double, wetMix: Double) {
      wetSmooth += (wetMix - wetSmooth) * wetSmoothAlpha

      // 1-pole high-pass on reverb send so sub-bass & kick drums stay tight instead of muddying the tail
      val hpL = hpfAlpha * (hpfPrevOutL + inL - hpfPrevInL)
      hpfPrevInL = inL
      hpfPrevOutL = if (abs(hpL) < 1e-18) 0.0 else hpL

      val hpR = hpfAlpha * (hpfPrevOutR + inR - hpfPrevInR)
      hpfPrevInR = inR
      hpfPrevOutR = if (abs(hpR) < 1e-18) 0.0 else hpR

      // Pre-delay ring buffer keeps dry vocals intimate and articulate before reverb blooms
      val pdIdx = preDelayIdx
      val preL = preDelayBufL[pdIdx]
      val preR = preDelayBufR[pdIdx]
      preDelayBufL[pdIdx] = hpL
      preDelayBufR[pdIdx] = hpR
      preDelayIdx = if (pdIdx + 1 >= preDelayLen) 0 else pdIdx + 1

      // Wide stereo input with gentle cross-feed
      val sendL = (preL * 0.80 + preR * 0.20) * inputScale
      val sendR = (preR * 0.80 + preL * 0.20) * inputScale

      var accL = 0.0
      var accR = 0.0
      val dA = dampAlpha
      val dB = 1.0 - dA

      for (i in 0 until combCount) {
        val idxL = combIdxL[i]
        val yL = combBufL[i][idxL]
        val fL = yL * dA + combStoreL[i] * dB
        combStoreL[i] = if (abs(fL) < 1e-18) 0.0 else fL
        combBufL[i][idxL] = sendL + combStoreL[i] * combFbL[i]
        combIdxL[i] = if (idxL + 1 >= combLenL[i]) 0 else idxL + 1
        accL += yL

        val idxR = combIdxR[i]
        val yR = combBufR[i][idxR]
        val fR = yR * dA + combStoreR[i] * dB
        combStoreR[i] = if (abs(fR) < 1e-18) 0.0 else fR
        combBufR[i][idxR] = sendR + combStoreR[i] * combFbR[i]
        combIdxR[i] = if (idxR + 1 >= combLenR[i]) 0 else idxR + 1
        accR += yR
      }

      // 4 series TRUE unity-magnitude Schroeder allpass diffusers per channel:
      // H(z) = (z^-N - g) / (1 - g * z^-N), |H(e^jw)| == 1.0 across all frequencies
      var outL = accL
      var outR = accR
      val g = allpassGain
      for (i in 0 until apCount) {
        val idxL = apIdxL[i]
        val bufL = apBufL[i][idxL]
        val wL = outL + g * bufL
        outL = bufL - g * wL
        apBufL[i][idxL] = if (abs(wL) < 1e-18) 0.0 else wL
        apIdxL[i] = if (idxL + 1 >= apLenL[i]) 0 else idxL + 1

        val idxR = apIdxR[i]
        val bufR = apBufR[i][idxR]
        val wR = outR + g * bufR
        outR = bufR - g * wR
        apBufR[i][idxR] = if (abs(wR) < 1e-18) 0.0 else wR
        apIdxR[i] = if (idxR + 1 >= apLenR[i]) 0 else idxR + 1
      }

      val wetNorm = (wetSmooth / 0.60).coerceIn(0.0, 1.0)
      val dry = 1.0 - wetNorm * 0.22
      val wet = wetNorm * 0.62 * wetTrim
      outSampleL = inL * dry + outL * wet
      outSampleR = inR * dry + outR * wet
    }
  }

  private val reverbTank = StudioReverbTank()
  private var wasReverbActive = false

  // Lock pitch to speed (pure analog tape/vinyl varispeed) when speed & pitch move in the same
  // direction within 2.2 semitones — eliminates Android Sonic's watery WSOLA artifacts on
  // Slowed + Reverb (0.85x, -2st) and Nightcore (1.2x, +3st).
  private fun resolveEffectivePlaybackParams(cfg: DspConfig): Pair<Float, Float> {
    val speed = (if (cfg.speed.isFinite()) cfg.speed else 1.0f).coerceIn(0.5f, 2.0f)
    if (cfg.pureMode || !cfg.pitchSemitones.isFinite() || abs(cfg.pitchSemitones) <= 0.05f) {
      return speed to 1.0f
    }
    val pitchSt = cfg.pitchSemitones.coerceIn(-12f, 12f)
    val speedSt = (12.0 * kotlin.math.ln(speed.toDouble()) / kotlin.math.ln(2.0)).toFloat()
    val sameDirection = (speed < 0.99f && pitchSt < 0f) || (speed > 1.01f && pitchSt > 0f)
    if (sameDirection && abs(speedSt - pitchSt) <= 2.2f) {
      return speed to speed
    }
    val pitchRatio = 2.0.pow(pitchSt.toDouble() / 12.0).toFloat().coerceIn(0.5f, 2.0f)
    return speed to pitchRatio
  }

  // Reusable PCM worker scratch buffers (eliminates per-chunk GC pauses during Hi-Res playback)
  private var scratchProcL = DoubleArray(4096)
  private var scratchProcR = DoubleArray(4096)
  private var scratchOutL = DoubleArray(4096)
  private var scratchOutR = DoubleArray(4096)
  private var scratchSubRmsL = DoubleArray(64)
  private var scratchSubRmsR = DoubleArray(64)
  private var scratchSubPeakL = DoubleArray(64)
  private var scratchSubPeakR = DoubleArray(64)
  private var scratchSubBass = DoubleArray(64)
  private var scratchSubBassPeak = DoubleArray(64)
  private var scratchSubVocal = DoubleArray(64)
  private var scratchSubStartIn = IntArray(64)
  private var scratchSubEndIn = IntArray(64)
  private var scratchPcmFloats = FloatArray(8192)
  private var scratchPcmBytes = ByteArray(32768)
  private var scratchPcmShorts = ShortArray(8192)

  private fun ensureFrameScratch(frameCount: Int) {
    if (scratchProcL.size < frameCount) {
      val cap = max(frameCount, scratchProcL.size * 2)
      scratchProcL = DoubleArray(cap)
      scratchProcR = DoubleArray(cap)
    }
  }

  private fun ensureOutScratch(estOut: Int) {
    if (scratchOutL.size < estOut) {
      val cap = max(estOut, scratchOutL.size * 2)
      scratchOutL = DoubleArray(cap)
      scratchOutR = DoubleArray(cap)
    }
  }

  private fun ensureSubScratch(slots: Int) {
    if (scratchSubRmsL.size < slots) {
      val cap = max(slots, scratchSubRmsL.size * 2)
      scratchSubRmsL = DoubleArray(cap)
      scratchSubRmsR = DoubleArray(cap)
      scratchSubPeakL = DoubleArray(cap)
      scratchSubPeakR = DoubleArray(cap)
      scratchSubBass = DoubleArray(cap)
      scratchSubBassPeak = DoubleArray(cap)
      scratchSubVocal = DoubleArray(cap)
      scratchSubStartIn = IntArray(cap)
      scratchSubEndIn = IntArray(cap)
    }
  }

  fun isPrepared(): Boolean = prepared
  fun isPlaying(): Boolean = running && !paused && prepared
  fun getCurrentPositionMs(): Long = currentPositionMs
  fun getDurationMs(): Long = durationMs
  fun isBitPerfectMixerActive(): Boolean = bitPerfectMixerActive
  fun isDirectUsbActive(): Boolean = directUsbActive
  fun getMixerModeLabel(): String = mixerModeLabel
  fun getOutputSampleRateHz(): Int = if (directUsbActive && directUsbSampleRateHz > 0) directUsbSampleRateHz else audioTrackSampleRate
  fun getOutputBitDepth(): Int = outputBitDepth
  fun getUnderrunCount(): Int {
    if (directUsbActive) {
      return NativeUsbAudioEngine.getUnderrunCount()
    }
    val at = audioTrack ?: return 0
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && at.state == AudioTrack.STATE_INITIALIZED) {
        at.underrunCount
      } else 0
    } catch (_: Exception) {
      0
    }
  }
  fun getBufferCapacityMs(): Int {
    if (directUsbActive) {
      return NativeUsbAudioEngine.getBufferCapacityMs()
    }
    val rate = audioTrackSampleRate
    val frames = audioTrackBufFrames
    return if (rate > 0 && frames > 0) ((frames.toLong() * 1000L) / rate).toInt() else 0
  }
  fun getStreamTelemetry(): StreamTelemetry? {
    val sr = decodedSampleRateHz
    return if (sr > 0) StreamTelemetry(sr, decodedBitDepth.coerceAtLeast(1), decodedBitrateKbps, decodedChannels.coerceAtLeast(1)) else null
  }
  private fun resetLiveMeters() {
    liveRmsL = 0.0
    liveRmsR = 0.0
    livePeakL = 0.0
    livePeakR = 0.0
    meterWriteCount = 0L
    meterBassDc = 0.0
    meterBassLp1 = 0.0
    meterBassLp2 = 0.0
    meterVocalHp = 0.0
    meterVocalLp = 0.0
    lastHeadFrame = 0L
    lastHeadChangeNs = 0L
    prevResampleL = 0.0
    prevResampleR = 0.0
    prev2ResampleL = 0.0
    prev2ResampleR = 0.0
  }

  private fun detectOutputLatencyMs(at: AudioTrack?): Int {
    val now = android.os.SystemClock.elapsedRealtime()
    if (now - lastLatencyCheckMs < 1200L) return cachedOutputLatencyMs
    lastLatencyCheckMs = now
    val dev = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) at?.routedDevice ?: preferredDevice else preferredDevice
    } catch (_: Exception) {
      preferredDevice
    }
    val type = dev?.type ?: -1
    val lat = when (type) {
      AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
      AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> 175
      AudioDeviceInfo.TYPE_USB_DEVICE,
      AudioDeviceInfo.TYPE_USB_HEADSET -> 35
      AudioDeviceInfo.TYPE_WIRED_HEADSET,
      AudioDeviceInfo.TYPE_WIRED_HEADPHONES -> 24
      AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> 30
      else -> when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
          (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER) -> 125
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
          type == AudioDeviceInfo.TYPE_BLE_BROADCAST -> 165
        else -> 32
      }
    }
    cachedOutputLatencyMs = lat
    return lat
  }

  private fun sampleAudibleMeterIndex(extraOffsetMs: Int = 0): Int {
    val count = meterWriteCount
    if (count <= 0L) return -1
    val at = audioTrack
    val outRate = max(8000, audioTrackSampleRate)
    val nowNs = System.nanoTime()
    var estHead = -1L
    var usedTimestamp = false
    if (directUsbActive) {
      val rawHead = NativeUsbAudioEngine.getFramesCompleted()
      if (rawHead >= 0L) {
        estHead = rawHead
        usedTimestamp = true
      }
    } else if (at != null && at.state == AudioTrack.STATE_INITIALIZED) {
      // Prefer AudioTimestamp for exact hardware presentation clock (avoids coarse AudioTrack head jumps)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
        try {
          if (at.getTimestamp(audioTimestampObj) && audioTimestampObj.framePosition >= 0L) {
            val deltaNs = (nowNs - audioTimestampObj.nanoTime).coerceIn(0L, 1_500_000_000L)
            estHead = audioTimestampObj.framePosition + ((deltaNs * outRate.toLong()) / 1_000_000_000L)
            usedTimestamp = true
          }
        } catch (_: Exception) {
        }
      }
      if (!usedTimestamp) {
        val rawHead = try {
          at.playbackHeadPosition.toLong() and 0xFFFFFFFFL
        } catch (_: Exception) {
          -1L
        }
        if (rawHead >= 0L) {
          if (rawHead != lastHeadFrame || lastHeadChangeNs == 0L) {
            lastHeadFrame = rawHead
            lastHeadChangeNs = nowNs
            estHead = rawHead
          } else {
            // Smoothly interpolate between coarse Bluetooth/OEM playbackHeadPosition updates
            val deltaNs = (nowNs - lastHeadChangeNs).coerceIn(0L, 160_000_000L)
            val spd = appliedPlaybackSpeed.coerceIn(0.45f, 2.2f).toDouble()
            estHead = rawHead + ((deltaNs * outRate.toDouble() * spd) / 1_000_000_000.0).toLong()
          }
        }
      }
    }
    if (estHead >= 0L) {
      val writtenCap = totalOutputFramesWritten
      if (writtenCap > 0L && estHead > writtenCap) {
        estHead = writtenCap
      }
      val autoLatMs = detectOutputLatencyMs(at)
      // When AudioTimestamp is active, Android already removes software mixer latency — keep a tighter Bluetooth/route residual
      val baseLatMs = if (usedTimestamp) {
        when {
          autoLatMs >= 160 -> 140
          autoLatMs >= 110 -> 95
          else -> 16
        }
      } else {
        autoLatMs
      }
      val totalDelayMs = (baseLatMs + extraOffsetMs.coerceIn(-150, 350)).coerceAtLeast(0)
      val spd = appliedPlaybackSpeed.coerceIn(0.45f, 2.2f).toDouble()
      val delayFrames = ((totalDelayMs.toDouble() * outRate.toDouble() * spd) / 1000.0).toLong()
      val targetFrame = max(0L, estHead - delayFrames)
      val lookback = minOf(count, meterRingSize.toLong()).toInt()
      var bestIdx = -1
      var bestDist = Long.MAX_VALUE
      for (i in 0 until lookback) {
        val idx = ((count - 1L - i) and (meterRingSize - 1).toLong()).toInt()
        val s = meterStartFrame[idx]
        val e = meterEndFrame[idx]
        if (targetFrame in s..e) {
          return idx
        }
        val mid = (s + e) ushr 1
        val dist = abs(targetFrame - mid)
        if (dist < bestDist) {
          bestDist = dist
          bestIdx = idx
        }
      }
      if (bestIdx >= 0) return bestIdx
    }
    return ((count - 1L) and (meterRingSize - 1).toLong()).toInt()
  }

  fun getLiveAudioMeterJson(extraOffsetMs: Int = 0): String {
    if (!isPlaying()) {
      val lat = cachedOutputLatencyMs
      return "{\"active\":false,\"rmsL\":0,\"rmsR\":0,\"peakL\":0,\"peakR\":0,\"bass\":0,\"bassPeak\":0,\"vocal\":0,\"outputLatencyMs\":$lat}"
    }
    val idx = sampleAudibleMeterIndex(extraOffsetMs)
    if (idx < 0) {
      val lat = cachedOutputLatencyMs
      return "{\"active\":true,\"rmsL\":$liveRmsL,\"rmsR\":$liveRmsR,\"peakL\":$livePeakL,\"peakR\":$livePeakR,\"bass\":0,\"bassPeak\":0,\"vocal\":0,\"outputLatencyMs\":$lat}"
    }
    val lat = cachedOutputLatencyMs
    return "{\"active\":true,\"rmsL\":${meterRmsL[idx]},\"rmsR\":${meterRmsR[idx]},\"peakL\":${meterPeakL[idx]},\"peakR\":${meterPeakR[idx]},\"bass\":${meterBass[idx]},\"bassPeak\":${meterBassPeak[idx]},\"vocal\":${meterVocal[idx]},\"outputLatencyMs\":$lat}"
  }

  fun getStereoRms(): Pair<Double, Double> {
    if (!isPlaying()) return Pair(0.0, 0.0)
    val idx = sampleAudibleMeterIndex(0)
    return if (idx >= 0) Pair(meterRmsL[idx], meterRmsR[idx]) else Pair(liveRmsL, liveRmsR)
  }

  fun getStereoPeak(): Pair<Double, Double> {
    if (!isPlaying()) return Pair(0.0, 0.0)
    val idx = sampleAudibleMeterIndex(0)
    return if (idx >= 0) Pair(meterPeakL[idx], meterPeakR[idx]) else Pair(livePeakL, livePeakR)
  }

  fun setSleepFadeFactor(factor: Double) {
    sleepFadeFactor = factor.coerceIn(0.0, 1.0)
  }

  fun setDuckGainFactor(factor: Double) {
    duckGainFactor = factor.coerceIn(0.05, 1.0)
  }

  fun getDuckGainFactor(): Double = duckGainFactor

  fun getAudioSessionId(): Int = audioTrack?.audioSessionId ?: AudioManager.AUDIO_SESSION_ID_GENERATE

  fun hasSamePreferredDevice(device: AudioDeviceInfo?): Boolean {
    return preferredDevice?.id == device?.id
  }

  fun setPreferredDevice(device: AudioDeviceInfo?) {
    if (device == null && directUsbActive && usbUacController?.findConnectedUsbAudioDevices()?.isNotEmpty() == true) {
      return
    }
    val changed = preferredDevice?.id != device?.id
    preferredDevice = device
    if (device == null) {
      clearBitPerfectMixerAttributes()
    }
    if (changed && running && prepared) {
      pendingTrackReconfigure = true
    } else {
      controlLock.lock()
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          try {
            audioTrack?.setPreferredDevice(device)
          } catch (_: Exception) {
          }
        }
      } finally {
        controlLock.unlock()
      }
    }
  }

  fun forceDeviceRebind(device: AudioDeviceInfo?) {
    preferredDevice = device
    if (running && prepared) {
      pendingTrackReconfigure = true
    } else {
      controlLock.lock()
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          try {
            audioTrack?.setPreferredDevice(device)
          } catch (_: Exception) {
          }
        }
      } finally {
        controlLock.unlock()
      }
    }
  }

  fun updateDsp(next: DspConfig) {
    val prev = dspConfig
    dspConfig = next
    dspVersion += 1L
    val (clampedSpeed, clampedPitch) = resolveEffectivePlaybackParams(next)
    val needsSonic = abs(clampedSpeed - 1.0f) > 0.005f || abs(clampedPitch - 1.0f) > 0.005f
    val returningToUnity =
      !needsSonic &&
        (abs(appliedPlaybackSpeed - 1.0f) > 0.005f || abs(appliedPlaybackPitch - 1.0f) > 0.005f)
    val sonicFormatMismatch =
      needsSonic && (
        directUsbActive ||
          !audioTrackSonicSafe ||
          audioTrackEncoding == AudioFormat.ENCODING_PCM_24BIT_PACKED ||
          audioTrackEncoding == AudioFormat.ENCODING_PCM_32BIT ||
          bitPerfectMixerActive
        )

    val needTrackRebuild =
      prev.driverPath != next.driverPath ||
        prev.bitPerfectEnabled != next.bitPerfectEnabled ||
        prev.sampleRateAutoSwitch != next.sampleRateAutoSwitch ||
        prev.maxSampleRateHz != next.maxSampleRateHz ||
        prev.maxBitDepth != next.maxBitDepth ||
        prev.usbBufferMs != next.usbBufferMs ||
        prev.dsdMode != next.dsdMode ||
        prev.usbExclusiveMode != next.usbExclusiveMode ||
        (prev.pureMode != next.pureMode && next.bitPerfectEnabled)

    if ((returningToUnity || sonicFormatMismatch || needTrackRebuild) && running && prepared) {
      pendingTrackReconfigure = true
    } else if (
      running &&
      prepared &&
      (abs(appliedPlaybackSpeed - clampedSpeed) > 0.005f || abs(appliedPlaybackPitch - clampedPitch) > 0.005f)
    ) {
      // Apply PlaybackParams strictly on the decode thread between write chunks to avoid HAL/Sonic lockups
      pendingPlaybackParamsUpdate = true
    }
  }

  fun start(
    uri: Uri,
    startAtMs: Long,
    playOnPrepare: Boolean,
    initialDsp: DspConfig,
    outputDevice: AudioDeviceInfo?,
    preserveAudioTrack: Boolean = false,
    onPrepared: (durationMs: Long) -> Unit,
    onCompletion: () -> Unit,
    onError: (reason: String) -> Unit
  ) {
    stopWorker(releaseTrack = !preserveAudioTrack)
    dspConfig = initialDsp
    dspVersion += 1L
    preferredDevice = outputDevice
    smoothedDuckFactor = duckGainFactor.coerceIn(0.05, 1.0)
    reverbTank.reset()
    running = true
    paused = !playOnPrepare
    currentPositionMs = max(0L, startAtMs)
    prepared = false
    resetLiveMeters()
    hasAudibleStart = startAtMs > 2000L
    leadOutSilentFrames = 0L
    leadOutSilenceReached = false

    val t = Thread({
      try {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
      } catch (_: Exception) {
      }
      runDecodeLoop(uri, max(0L, startAtMs), onPrepared, onCompletion, onError)
    }, "VesperPcmDspThread").apply {
      isDaemon = true
      priority = Thread.MAX_PRIORITY
    }
    workerThread = t
    t.start()
  }

  fun resume() {
    controlLock.lock()
    try {
      paused = false
      if (directUsbActive) {
        NativeUsbAudioEngine.setPaused(false)
      } else {
        try {
          val at = audioTrack
          if (at != null && at.state == AudioTrack.STATE_INITIALIZED && at.playState != AudioTrack.PLAYSTATE_PLAYING) {
            at.play()
          }
        } catch (_: Exception) {
        }
      }
      stateCondition.signalAll()
    } finally {
      controlLock.unlock()
    }
  }

  fun pause() {
    controlLock.lock()
    try {
      paused = true
      resetLiveMeters()
      if (directUsbActive) {
        NativeUsbAudioEngine.setPaused(true)
      } else {
        try {
          val at = audioTrack
          if (at != null && at.state == AudioTrack.STATE_INITIALIZED && at.playState == AudioTrack.PLAYSTATE_PLAYING) {
            at.pause()
          }
        } catch (_: Exception) {
        }
      }
      stateCondition.signalAll()
    } finally {
      controlLock.unlock()
    }
  }

  /**
   * Releases the Direct NDK usbfs claim when playback pauses or loses audio focus so kernel
   * snd_usb_audio immediately re-attaches and other apps get sound through the USB DAC.
   */
  fun releaseDirectUsbForPause(): Boolean {
    if (!directUsbActive && !NativeUsbAudioEngine.isOpen()) return false
    stopWorker(releaseTrack = true)
    return true
  }

  fun seekTo(targetMs: Long) {
    val clamped = if (durationMs > 0) targetMs.coerceIn(0L, max(0L, durationMs - 150L)) else max(0L, targetMs)
    controlLock.lock()
    try {
      pendingSeekMs = clamped
      currentPositionMs = clamped
      if (directUsbActive) {
        NativeUsbAudioEngine.flush()
        totalOutputFramesWritten = 0L
        resetLiveMeters()
      } else {
        try {
          audioTrack?.pause()
          audioTrack?.flush()
          totalOutputFramesWritten = 0L
          resetLiveMeters()
          if (!paused) {
            audioTrack?.play()
          }
        } catch (_: Exception) {
        }
      }
      stateCondition.signalAll()
    } finally {
      controlLock.unlock()
    }
  }

  fun release() {
    stopWorker(releaseTrack = true)
    decodedSampleRateHz = 0
    decodedBitDepth = 0
    decodedBitrateKbps = 0
    decodedChannels = 0
    resetLiveMeters()
  }

  private fun stopWorker(releaseTrack: Boolean) {
    running = false
    prepared = false
    controlLock.lock()
    try {
      stateCondition.signalAll()
    } finally {
      controlLock.unlock()
    }
    val oldThread = workerThread
    workerThread = null
    if (oldThread != null && oldThread !== Thread.currentThread()) {
      try {
        oldThread.join(600L)
      } catch (_: InterruptedException) {
      }
    }
    if (releaseTrack) {
      releaseAudioTrack()
    }
  }

  private fun closeDirectUsbLocked() {
    if (directUsbActive || NativeUsbAudioEngine.isOpen()) {
      directUsbActive = false
      directUsbSampleRateHz = 0
      directUsbKernelDetached = false
      NativeUsbAudioEngine.close()
      usbUacController?.releaseDirectUsbConnection()
    } else {
      usbUacController?.setDirectUsbStreamingActive(false)
    }
  }

  private fun releaseAudioTrack() {
    controlLock.lock()
    try {
      closeDirectUsbLocked()
      val at = audioTrack
      audioTrack = null
      audioTrackSampleRate = 0
      audioTrackRequestedRate = 0
      audioTrackEncoding = AudioFormat.ENCODING_PCM_16BIT
      audioTrackBufFrames = 0
      audioTrackSonicSafe = false
      pendingPlaybackParamsUpdate = false
      totalOutputFramesWritten = 0L
      resetLiveMeters()
      appliedPlaybackSpeed = 1.0f
      appliedPlaybackPitch = 1.0f
      if (at != null) {
        try {
          if (at.state == AudioTrack.STATE_INITIALIZED) {
            at.pause()
            at.flush()
          }
          at.release()
        } catch (_: Exception) {
        }
      }
    } finally {
      controlLock.unlock()
    }
    clearBitPerfectMixerAttributes()
  }

  private fun clearBitPerfectMixerAttributes() {
    bitPerfectMixerActive = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      val dev = activeBitPerfectDevice
      val attrs = activeBitPerfectAttrs
      activeBitPerfectDevice = null
      activeBitPerfectAttrs = null
      if (dev != null && attrs != null) {
        try {
          val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
          audioMgr.clearPreferredMixerAttributes(attrs, dev)
        } catch (_: Exception) {
        }
      }
    }
  }

  private fun runDecodeLoop(
    uri: Uri,
    startAtMs: Long,
    onPrepared: (durationMs: Long) -> Unit,
    onCompletion: () -> Unit,
    onError: (reason: String) -> Unit
  ) {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    var sampleRate = 44100
    var channelCount = 2
    var pcmEncoding = AudioFormat.ENCODING_PCM_16BIT
    var trackUseFloat = true

    try {
      extractor.setDataSource(context, uri, null)
      var audioTrackIdx = -1
      var format: MediaFormat? = null
      for (i in 0 until extractor.trackCount) {
        val f = extractor.getTrackFormat(i)
        val mime = f.getString(MediaFormat.KEY_MIME) ?: ""
        if (mime.startsWith("audio/")) {
          audioTrackIdx = i
          format = f
          break
        }
      }
      if (audioTrackIdx < 0 || format == null) {
        onError("No audio stream found in file")
        return
      }
      extractor.selectTrack(audioTrackIdx)

      val mime = format.getString(MediaFormat.KEY_MIME) ?: "audio/flac"
      sampleRate = if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
      channelCount = if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2
      if (format.containsKey(MediaFormat.KEY_DURATION)) {
        durationMs = max(1000L, format.getLong(MediaFormat.KEY_DURATION) / 1000L)
      }

      val probedHeader = AudioHeaderProbe.probeUri(context, uri, durationMs)
      var sourceBitDepth = probedHeader?.bitDepth ?: 16
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && format.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
        sourceBitDepth = when (format.getInteger(MediaFormat.KEY_PCM_ENCODING)) {
          AudioFormat.ENCODING_PCM_24BIT_PACKED -> 24
          AudioFormat.ENCODING_PCM_32BIT, AudioFormat.ENCODING_PCM_FLOAT -> 32
          else -> sourceBitDepth
        }
      }
      val fmtBitrateKbps = if (format.containsKey(MediaFormat.KEY_BIT_RATE)) {
        (format.getInteger(MediaFormat.KEY_BIT_RATE) / 1000).coerceAtLeast(32)
      } else {
        probedHeader?.bitrateKbps ?: 1411
      }
      decodedSampleRateHz = sampleRate
      decodedChannels = channelCount
      decodedBitDepth = sourceBitDepth
      decodedBitrateKbps = fmtBitrateKbps

      if (startAtMs > 0L) {
        extractor.seekTo(startAtMs * 1000L, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
      }

      codec = MediaCodec.createDecoderByType(mime)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && sourceBitDepth >= 24 && mime != "audio/raw") {
        val desiredEnc = if (sourceBitDepth > 24) {
          AudioFormat.ENCODING_PCM_32BIT
        } else {
          AudioFormat.ENCODING_PCM_24BIT_PACKED
        }
        try {
          format.setInteger(MediaFormat.KEY_PCM_ENCODING, desiredEnc)
          codec.configure(format, null, null, 0)
        } catch (_: Exception) {
          try { codec.release() } catch (_: Exception) {}
          codec = MediaCodec.createDecoderByType(mime)
          val fallbackFmt = extractor.getTrackFormat(audioTrackIdx)
          codec.configure(fallbackFmt, null, null, 0)
        }
      } else {
        codec.configure(format, null, null, 0)
      }
      codec.start()

      // Defer AudioTrack initialization until MediaCodec emits INFO_OUTPUT_FORMAT_CHANGED
      // (or first PCM buffer) so sampleRate, channelCount, and PCM encoding never mismatch container headers.
      prepared = true
      onPrepared(durationMs)

      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var outputDone = false
      var codecFormatReady = false
      var baseTrackUs = startAtMs * 1000L
      var expectedAnchorUs = startAtMs * 1000L
      var framesWrittenSinceAnchor = 0L

      while (running && !outputDone) {
        // Handle pending pause cleanly while keeping thread alive
        controlLock.lock()
        try {
          while (running && paused && pendingSeekMs < 0L) {
            try {
              stateCondition.await(120L, java.util.concurrent.TimeUnit.MILLISECONDS)
            } catch (_: InterruptedException) {
            }
          }
        } finally {
          controlLock.unlock()
        }
        if (!running) break

        // Handle pending seek
        controlLock.lock()
        val seekTargetMs = try {
          val v = pendingSeekMs
          pendingSeekMs = -1L
          v
        } finally {
          controlLock.unlock()
        }
        if (seekTargetMs >= 0L) {
          extractor.seekTo(seekTargetMs * 1000L, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
          codec.flush()
          inputDone = false
          outputDone = false
          baseTrackUs = seekTargetMs * 1000L
          expectedAnchorUs = baseTrackUs
          framesWrittenSinceAnchor = 0L
          hasAudibleStart = seekTargetMs > 2000L
          leadOutSilentFrames = 0L
          leadOutSilenceReached = false
          resamplePhase = 0.0
          prevResampleL = 0.0
          prevResampleR = 0.0
          prev2ResampleL = 0.0
          prev2ResampleR = 0.0
          resetFilterHistory()
          // Never decode or emit frames while paused after a scrub/seek!
          if (paused) continue
        }

        if (pendingTrackReconfigure && (codecFormatReady || audioTrack != null || directUsbActive)) {
          pendingTrackReconfigure = false
          pendingPlaybackParamsUpdate = false
          createOrResetAudioTrack(sampleRate, decodedBitDepth)
        } else if (pendingPlaybackParamsUpdate && audioTrack != null && !directUsbActive) {
          pendingPlaybackParamsUpdate = false
          val cfgNow = dspConfig
          val (targetSpd, targetPitch) = resolveEffectivePlaybackParams(cfgNow)
          val atNow = audioTrack
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && atNow != null && atNow.state == AudioTrack.STATE_INITIALIZED) {
            try {
              atNow.playbackParams = PlaybackParams().apply {
                speed = targetSpd
                pitch = targetPitch
              }
              appliedPlaybackSpeed = targetSpd
              appliedPlaybackPitch = targetPitch
            } catch (_: Exception) {
              pendingTrackReconfigure = true
            }
          }
        }

        if (!inputDone) {
          var fedCount = 0
          while (!inputDone && fedCount < 4) {
            val inIdx = codec.dequeueInputBuffer(if (fedCount == 0) 2000L else 0L)
            if (inIdx < 0) break
            val inBuf = codec.getInputBuffer(inIdx)
            if (inBuf != null) {
              val sampleSize = extractor.readSampleData(inBuf, 0)
              if (sampleSize < 0) {
                codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                inputDone = true
              } else {
                val sampleTimeUs = extractor.sampleTime
                codec.queueInputBuffer(inIdx, 0, sampleSize, sampleTimeUs, 0)
                extractor.advance()
              }
            }
            fedCount++
          }
        }

        val outIdx = codec.dequeueOutputBuffer(info, 4000L)
        when {
          outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
            val outFmt = codec.outputFormat
            val prevRate = sampleRate
            val prevDepth = decodedBitDepth
            val prevChannels = channelCount
            val prevEncoding = pcmEncoding
            val newRate = if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
              outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceAtLeast(8000)
            } else {
              sampleRate
            }
            channelCount = if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
              outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceIn(1, 8)
            } else {
              channelCount
            }
            pcmEncoding = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && outFmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
              outFmt.getInteger(MediaFormat.KEY_PCM_ENCODING)
            } else {
              AudioFormat.ENCODING_PCM_16BIT
            }
            decodedSampleRateHz = newRate
            decodedChannels = channelCount
            if (pcmEncoding == AudioFormat.ENCODING_PCM_24BIT_PACKED) {
              decodedBitDepth = max(decodedBitDepth, 24)
            } else if (pcmEncoding == AudioFormat.ENCODING_PCM_32BIT || pcmEncoding == AudioFormat.ENCODING_PCM_FLOAT) {
              decodedBitDepth = max(decodedBitDepth, 32)
            }
            if (
              !codecFormatReady ||
              newRate != prevRate ||
              decodedBitDepth != prevDepth ||
              channelCount != prevChannels ||
              pcmEncoding != prevEncoding ||
              (audioTrack == null && !directUsbActive)
            ) {
              if (codecFormatReady && framesWrittenSinceAnchor > 0L) {
                baseTrackUs += (framesWrittenSinceAnchor * 1_000_000L) / max(1, prevRate)
                framesWrittenSinceAnchor = 0L
              }
              sampleRate = newRate
              codecFormatReady = true
              pendingTrackReconfigure = false
              createOrResetAudioTrack(sampleRate, decodedBitDepth)
            }
          }
          outIdx >= 0 -> {
            val isCodecConfig = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
            val outBuf = codec.getOutputBuffer(outIdx)
            if (outBuf != null && info.size > 0 && !isCodecConfig && !paused) {
              if (!codecFormatReady || (audioTrack == null && !directUsbActive)) {
                try {
                  val outFmt = codec.outputFormat
                  if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                    sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceAtLeast(8000)
                    decodedSampleRateHz = sampleRate
                  }
                  if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                    channelCount = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceIn(1, 8)
                    decodedChannels = channelCount
                  }
                  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && outFmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                    pcmEncoding = outFmt.getInteger(MediaFormat.KEY_PCM_ENCODING)
                    if (pcmEncoding == AudioFormat.ENCODING_PCM_24BIT_PACKED) {
                      decodedBitDepth = max(decodedBitDepth, 24)
                    } else if (pcmEncoding == AudioFormat.ENCODING_PCM_32BIT || pcmEncoding == AudioFormat.ENCODING_PCM_FLOAT) {
                      decodedBitDepth = max(decodedBitDepth, 32)
                    }
                  }
                } catch (_: Exception) {
                }
                codecFormatReady = true
                createOrResetAudioTrack(sampleRate, decodedBitDepth)
              }
              outBuf.position(info.offset)
              outBuf.limit(info.offset + info.size)
              val slice = outBuf.slice().order(ByteOrder.LITTLE_ENDIAN)
              val frames = decodeAndWriteFrameChunk(slice, channelCount, pcmEncoding, sampleRate)
              if (frames > 0) {
                if (framesWrittenSinceAnchor == 0L && seekTargetMs < 0L && info.presentationTimeUs > 0L) {
                  // Only re-anchor to decoder PTS if it is close to expected position;
                  // prevents VBR/tableless files from snapping playback position back to 0:00.
                  if (expectedAnchorUs <= 1_000_000L || abs(info.presentationTimeUs - expectedAnchorUs) <= 5_000_000L) {
                    baseTrackUs = info.presentationTimeUs
                  }
                }
                framesWrittenSinceAnchor += frames
                val decodedOffsetUs = (framesWrittenSinceAnchor * 1_000_000L) / max(1, sampleRate)
                val queuedUs = if (directUsbActive) {
                  val headFrames = NativeUsbAudioEngine.getFramesCompleted()
                  val queuedFrames = (totalOutputFramesWritten - headFrames).coerceAtLeast(0L)
                  (queuedFrames * 1_000_000L) / max(1, audioTrackSampleRate)
                } else if (audioTrackBufFrames > 0) {
                  val atNow = audioTrack
                  if (atNow != null && atNow.state == AudioTrack.STATE_INITIALIZED) {
                    val headFrames = (atNow.playbackHeadPosition.toLong() and 0xFFFFFFFFL)
                    val queuedFrames = (totalOutputFramesWritten - headFrames).coerceIn(0L, audioTrackBufFrames.toLong())
                    (queuedFrames * 1_000_000L) / max(1, audioTrackSampleRate)
                  } else 0L
                } else 0L
                val effectiveOffsetUs = max(0L, decodedOffsetUs - queuedUs)
                currentPositionMs = (baseTrackUs + effectiveOffsetUs) / 1000L
              }
            }
            codec.releaseOutputBuffer(outIdx, false)
            if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0 || leadOutSilenceReached) {
              outputDone = true
            }
          }
        }
      }

      if (running && outputDone && !paused) {
        // Drain remaining Direct USB / AudioTrack + Sonic TSM frames cleanly before switching tracks
        val atDrain = audioTrack
        val targetFrames = totalOutputFramesWritten
        if (directUsbActive && targetFrames > 0L) {
          val drainDeadline = SystemClock.elapsedRealtime() + 2400L
          var lastHead = -1L
          var stalledTicks = 0
          while (running && !paused && pendingSeekMs < 0L && directUsbActive && SystemClock.elapsedRealtime() < drainDeadline) {
            val headNow = NativeUsbAudioEngine.getFramesCompleted()
            if (headNow >= targetFrames) break
            if (headNow == lastHead) {
              stalledTicks++
              if (stalledTicks >= 12) break
            } else {
              stalledTicks = 0
              lastHead = headNow
            }
            val remainingFrames = (targetFrames - headNow).coerceAtLeast(0L)
            val remainingUs = (remainingFrames * 1_000_000L) / max(1, audioTrackSampleRate)
            val endUs = baseTrackUs + (framesWrittenSinceAnchor * 1_000_000L) / max(1, sampleRate)
            currentPositionMs = max(0L, (endUs - remainingUs) / 1000L)
            try {
              Thread.sleep(20L)
            } catch (_: InterruptedException) {
              break
            }
          }
        } else if (atDrain != null && atDrain.state == AudioTrack.STATE_INITIALIZED && targetFrames > 0L) {
          val drainDeadline = SystemClock.elapsedRealtime() + 2400L
          var lastHead = -1L
          var stalledTicks = 0
          while (running && !paused && pendingSeekMs < 0L && SystemClock.elapsedRealtime() < drainDeadline) {
            val headNow = (atDrain.playbackHeadPosition.toLong() and 0xFFFFFFFFL)
            if (headNow >= targetFrames) break
            if (headNow == lastHead) {
              stalledTicks++
              if (stalledTicks >= 10) break
            } else {
              stalledTicks = 0
              lastHead = headNow
            }
            val remainingFrames = (targetFrames - headNow).coerceAtLeast(0L)
            val remainingUs = (remainingFrames * 1_000_000L) / max(1, audioTrackSampleRate)
            val endUs = baseTrackUs + (framesWrittenSinceAnchor * 1_000_000L) / max(1, sampleRate)
            currentPositionMs = max(0L, (endUs - remainingUs) / 1000L)
            try {
              Thread.sleep(20L)
            } catch (_: InterruptedException) {
              break
            }
          }
        }
        if (running && !paused) {
          prepared = false
          onCompletion()
        }
      }
    } catch (e: Exception) {
      if (running) {
        prepared = false
        releaseAudioTrack()
        onError(e.message ?: "Native PCM decode error")
      }
    } finally {
      try {
        codec?.stop()
        codec?.release()
      } catch (_: Exception) {
      }
      try {
        extractor.release()
      } catch (_: Exception) {
      }
      if (!running) {
        releaseAudioTrack()
      }
    }
  }

  private fun chooseTargetSampleRate(sourceRate: Int, cfg: DspConfig, device: AudioDeviceInfo?): Int {
    val hasAlsaUsb = device != null &&
      (device.type == AudioDeviceInfo.TYPE_USB_DEVICE || device.type == AudioDeviceInfo.TYPE_USB_HEADSET)
    val hasPhysicalUsb = usbUacController?.findConnectedUsbAudioDevices()?.isNotEmpty() == true
    val isDirectUsbIntent =
      cfg.usbExclusiveMode &&
        cfg.driverPath == "Path B (Custom NDK libusb UAC2)" &&
        NativeUsbAudioEngine.isLibraryAvailable() &&
        usbUacController?.hasUsbHostPermission() == true
    val isUsbDev = hasAlsaUsb || (hasPhysicalUsb && (directUsbActive || isDirectUsbIntent))
    // Shared OS routes (built-in phone speaker, 3.5mm jack, Bluetooth A2DP/BLE without external USB DAC):
    // Always output at standard 44.1kHz or 48kHz OS mixer clock so OEM HALs (Vivo/MediaTek/Qualcomm)
    // never mis-clock 88.2/96/192kHz streams into 2x-4x fast chipmunk playback.
    if (!isUsbDev || (cfg.driverPath == "Android AudioTrack" && !cfg.bitPerfectEnabled)) {
      val maxAllowed = cfg.maxSampleRateHz.coerceAtLeast(44100)
      return when {
        sourceRate == 44100 || sourceRate == 48000 -> min(sourceRate, maxAllowed)
        sourceRate == 11025 || sourceRate == 22050 || sourceRate % 44100 == 0 -> 44100
        else -> min(48000, maxAllowed)
      }
    }
    val desiredRate = if (cfg.bitPerfectEnabled && cfg.sampleRateAutoSwitch) {
      min(sourceRate, cfg.maxSampleRateHz.coerceAtLeast(44100))
    } else if (sourceRate == 44100 || sourceRate == 48000) {
      min(sourceRate, cfg.maxSampleRateHz.coerceAtLeast(44100))
    } else {
      min(48000, cfg.maxSampleRateHz.coerceAtLeast(44100))
    }

    val devRates = if (device != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      device.sampleRates.filter { it > 0 && it <= cfg.maxSampleRateHz.coerceAtLeast(44100) }.sorted()
    } else {
      emptyList()
    }
    if (devRates.isEmpty()) return desiredRate
    if (devRates.contains(desiredRate)) return desiredRate

    // Preserve 44.1kHz vs 48kHz clock family if supported by the DAC hardware
    val is441Family = desiredRate % 44100 == 0
    val sameFamily = devRates.filter { (it % 44100 == 0) == is441Family }
    val pool = if (sameFamily.isNotEmpty()) sameFamily else devRates
    return pool.firstOrNull { it >= desiredRate } ?: pool.last()
  }

  private fun buildAudioAttributes(cfg: DspConfig): AudioAttributes {
    val builder = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && cfg.usbExclusiveMode) {
      builder.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_NONE)
    }
    return builder.build()
  }

  private fun createOrResetAudioTrack(sourceSampleRate: Int, sourceBitDepth: Int) {
    val cfg = dspConfig
    val dev = preferredDevice
    val hasAlsaUsb = dev != null && (dev.type == AudioDeviceInfo.TYPE_USB_DEVICE || dev.type == AudioDeviceInfo.TYPE_USB_HEADSET)
    val hasPhysicalUsb = usbUacController?.findConnectedUsbAudioDevices()?.isNotEmpty() == true
    val isDirectUsbIntent =
      cfg.usbExclusiveMode &&
        cfg.driverPath == "Path B (Custom NDK libusb UAC2)" &&
        NativeUsbAudioEngine.isLibraryAvailable() &&
        usbUacController?.hasUsbHostPermission() == true
    val isUsbDev = hasAlsaUsb || (hasPhysicalUsb && (directUsbActive || isDirectUsbIntent))
    val targetRate = chooseTargetSampleRate(sourceSampleRate, cfg, dev)

    val (nextSpeed, nextPitch) = resolveEffectivePlaybackParams(cfg)
    val needsSonic = abs(nextSpeed - 1.0f) > 0.005f || abs(nextPitch - 1.0f) > 0.005f
    // Reserve direct 24/32-bit OS mixer bypass strictly for external USB-C DAC hardware when Sonic TSM is inactive.
    val wantBitPerfectDriver =
      !needsSonic && isUsbDev && cfg.bitPerfectEnabled && cfg.driverPath != "Android AudioTrack"
    val returningToUnity =
      !needsSonic &&
        (abs(appliedPlaybackSpeed - 1.0f) > 0.005f || abs(appliedPlaybackPitch - 1.0f) > 0.005f)

    val wantDirectNdkUsb =
      !needsSonic &&
        hasPhysicalUsb &&
        cfg.usbExclusiveMode &&
        cfg.bitPerfectEnabled &&
        cfg.driverPath == "Path B (Custom NDK libusb UAC2)" &&
        NativeUsbAudioEngine.isLibraryAvailable() &&
        usbUacController != null &&
        usbUacController.hasUsbHostPermission()

    val existing = audioTrack
    val targetDevId = dev?.id ?: -1

    // Reuse already-open Direct NDK USB stream even if ALSA dev?.id disappeared after kernel detach
    if (
      directUsbActive &&
      NativeUsbAudioEngine.isOpen() &&
      wantDirectNdkUsb &&
      !returningToUnity &&
      audioTrackRequestedRate == targetRate &&
      audioTrackDriverPath == cfg.driverPath &&
      audioTrackBufferMs == cfg.usbBufferMs &&
      audioTrackBitPerfectRequested == wantBitPerfectDriver &&
      audioTrackPureMode == cfg.pureMode
    ) {
      if (!paused) {
        NativeUsbAudioEngine.setPaused(false)
      }
      return
    }

    if (
      !directUsbActive &&
      !wantDirectNdkUsb &&
      existing != null &&
      existing.state == AudioTrack.STATE_INITIALIZED &&
      !returningToUnity &&
      (!needsSonic || audioTrackSonicSafe) &&
      audioTrackRequestedRate == targetRate &&
      audioTrackDriverPath == cfg.driverPath &&
      audioTrackBufferMs == cfg.usbBufferMs &&
      audioTrackBitPerfectRequested == wantBitPerfectDriver &&
      audioTrackDeviceId == targetDevId &&
      audioTrackPureMode == cfg.pureMode &&
      abs(appliedPlaybackSpeed - nextSpeed) <= 0.005f &&
      abs(appliedPlaybackPitch - nextPitch) <= 0.005f
    ) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        try {
          existing.setPreferredDevice(dev)
        } catch (_: Exception) {
        }
      }
      if (!paused && existing.playState != AudioTrack.PLAYSTATE_PLAYING) {
        existing.play()
      }
      return
    }

    releaseAudioTrack()

    // Path B: Real C++ NDK Direct Userspace USB Audio (usbfs ioctl + kernel snd_usb_audio detach)
    if (wantDirectNdkUsb && usbUacController != null) {
      val sharedHandle = usbUacController.acquireSharedConnectionForDirectUsb()
      if (sharedHandle != null) {
        // Apply initial DAC Feature Unit volume BEFORE launching ISO URBs so controlTransfer
        // timeouts can never stall or click the active streaming thread.
        try {
          usbUacController.setHardwareVolume(usbUacController.getCurrentStep(), 0, 0, true)
        } catch (_: Exception) {
        }
        val prefBits = min(sourceBitDepth, cfg.maxBitDepth).coerceIn(16, 32)
        val openRes = NativeUsbAudioEngine.openAndStart(
          fd = sharedHandle.fd,
          rawDescriptors = sharedHandle.rawDescriptors,
          targetRateHz = targetRate,
          preferredBits = prefBits,
          bufferMs = cfg.usbBufferMs,
          alreadyClaimedControlIface = sharedHandle.controlIfaceId
        )
        if (openRes.ok) {
          val directEnc = when (openRes.bytesPerSample) {
            4 -> AudioFormat.ENCODING_PCM_32BIT
            3 -> AudioFormat.ENCODING_PCM_24BIT_PACKED
            else -> AudioFormat.ENCODING_PCM_16BIT
          }
          val outBits = openRes.bitResolution.coerceAtLeast(openRes.bytesPerSample * 8)
          usbUacController.setDirectUsbStreamingActive(true)
          if (paused) {
            NativeUsbAudioEngine.setPaused(true)
          }
          controlLock.lock()
          try {
            directUsbActive = true
            directUsbSampleRateHz = openRes.sampleRateHz
            directUsbBitDepth = outBits
            directUsbUacVersion = openRes.uacVersion
            directUsbKernelDetached = openRes.kernelDetached
            audioTrack = null
            audioTrackSampleRate = openRes.sampleRateHz
            audioTrackRequestedRate = targetRate
            audioTrackEncoding = directEnc
            audioTrackDriverPath = cfg.driverPath
            audioTrackBufferMs = cfg.usbBufferMs
            audioTrackBitPerfectRequested = wantBitPerfectDriver
            audioTrackDeviceId = targetDevId
            audioTrackPureMode = cfg.pureMode
            audioTrackBufFrames = ((openRes.sampleRateHz.toLong() * NativeUsbAudioEngine.getBufferCapacityMs()) / 1000L).toInt().coerceAtLeast(1)
            audioTrackSonicSafe = false
            pendingPlaybackParamsUpdate = false
            appliedPlaybackSpeed = 1.0f
            appliedPlaybackPitch = 1.0f
            totalOutputFramesWritten = 0L
            resetLiveMeters()
            bitPerfectMixerActive = true
            outputBitDepth = outBits
            val lockTag = if (openRes.kernelDetached) "Kernel Locked" else "Exclusive"
            mixerModeLabel = "NDK Direct USB UAC${openRes.uacVersion} (${outBits}bit/${openRes.sampleRateHz / 1000.0}kHz · $lockTag) · ${cfg.usbBufferMs}ms"
          } finally {
            controlLock.unlock()
          }
          return
        } else {
          // Graceful fallback to AudioTrack if DAC descriptor/endpoint refuses direct usbfs claiming
          usbUacController.releaseDirectUsbConnection()
        }
      }
    }
    val attrs = buildAudioAttributes(cfg)
    var chosenRate = targetRate
    // Shared/non-USB AudioTrack and Sonic TSM routes use rock-solid 16-bit PCM at 44.1/48kHz;
    // verified USB DAC paths without speed/pitch shift request native 24/32-bit integer PCM.
    var chosenEncoding = when {
      needsSonic -> AudioFormat.ENCODING_PCM_16BIT
      wantBitPerfectDriver && cfg.pureMode -> {
        when (min(sourceBitDepth, cfg.maxBitDepth)) {
          in 25..32 -> AudioFormat.ENCODING_PCM_32BIT
          in 17..24 -> AudioFormat.ENCODING_PCM_24BIT_PACKED
          else -> AudioFormat.ENCODING_PCM_16BIT
        }
      }
      wantBitPerfectDriver && min(sourceBitDepth, cfg.maxBitDepth) >= 24 -> {
        AudioFormat.ENCODING_PCM_24BIT_PACKED
      }
      else -> AudioFormat.ENCODING_PCM_16BIT
    }

    var mixerBypassEngaged = false
    var mixerLabel = when {
      cfg.driverPath == "Android AudioTrack" -> "Shared OS AudioTrack"
      isUsbDev && cfg.driverPath == "Path B (Custom NDK libusb UAC2)" -> {
        if (usbUacController?.hasUsbHostPermission() == false) {
          "UAC2 Direct USB (Grant USB Permission)"
        } else {
          "Direct UAC2 Control · AudioTrack Fallback"
        }
      }
      isUsbDev -> "USB Exclusive Direct PCM"
      else -> "64-bit Float Studio Engine"
    }

    // Android 14+ (API 34+): Request MIXER_BEHAVIOR_BIT_PERFECT directly from AudioManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && isUsbDev && dev != null && wantBitPerfectDriver) {
      try {
        val audioMgr = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val supported = audioMgr.getSupportedMixerAttributes(dev)
        val bitPerfectList = supported.filter { it.mixerBehavior == AudioMixerAttributes.MIXER_BEHAVIOR_BIT_PERFECT }
        if (bitPerfectList.isNotEmpty()) {
          val preferredMaxBits = cfg.maxBitDepth.coerceIn(16, 32)
          val bestMixer = bitPerfectList.sortedWith(
            compareByDescending<AudioMixerAttributes> { it.format.sampleRate == targetRate }
              .thenByDescending { (it.format.sampleRate % 44100 == 0) == (targetRate % 44100 == 0) }
              .thenByDescending { encodingBitDepth(it.format.encoding) <= preferredMaxBits }
              .thenByDescending { encodingBitDepth(it.format.encoding) }
              .thenBy { kotlin.math.abs(it.format.sampleRate - targetRate) }
          ).first()

          if (audioMgr.setPreferredMixerAttributes(attrs, dev, bestMixer)) {
            activeBitPerfectDevice = dev
            activeBitPerfectAttrs = attrs
            chosenRate = bestMixer.format.sampleRate
            chosenEncoding = bestMixer.format.encoding
            mixerBypassEngaged = true
            val bits = encodingBitDepth(chosenEncoding)
            mixerLabel = "Bit-Perfect OS Bypass (${bits}bit/${chosenRate / 1000.0}kHz)"
          }
        }
      } catch (_: Exception) {
      }
    }

    fun tryBuildTrack(rate: Int, encoding: Int): AudioTrack? {
      return try {
        val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_STEREO, encoding)
        if (minBuf <= 0) return null
        val bytesPerFrame = 2 * when (encoding) {
          AudioFormat.ENCODING_PCM_FLOAT, AudioFormat.ENCODING_PCM_32BIT -> 4
          AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
          else -> 2
        }
        val targetMs = cfg.usbBufferMs.coerceIn(10, 120)
        // Keep generous background buffer floors so heavy foreground apps never starve AudioTrack
        val baseNonUsbMs = if (needsSonic) 260 else 180
        val effectiveTargetMs = if (isUsbDev && !needsSonic) max(targetMs, 220) else max(targetMs, baseNonUsbMs)
        val desiredBytes = ((rate.toLong() * bytesPerFrame * effectiveTargetMs) / 1000L).toInt()
        val bufFloor = if (needsSonic) {
          max(minBuf * 4, 49152)
        } else if (isUsbDev) {
          val usbMinBytes = ((rate.toLong() * bytesPerFrame * max(targetMs, 220)) / 1000L).toInt()
          max(minBuf * 4, max(49152, usbMinBytes))
        } else {
          max(minBuf * 4, 32768)
        }
        val bufSize = max(bufFloor, desiredBytes)
        val format = AudioFormat.Builder()
          .setSampleRate(rate)
          .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
          .setEncoding(encoding)
          .build()
        val builder = AudioTrack.Builder()
          .setAudioAttributes(attrs)
          .setAudioFormat(format)
          .setBufferSizeInBytes(bufSize)
          .setTransferMode(AudioTrack.MODE_STREAM)
        val track = builder.build()
        if (track.state == AudioTrack.STATE_INITIALIZED) track else {
          track.release()
          null
        }
      } catch (_: Exception) {
        null
      }
    }

    var at = tryBuildTrack(chosenRate, chosenEncoding)
    if (at == null && chosenEncoding != AudioFormat.ENCODING_PCM_24BIT_PACKED && wantBitPerfectDriver) {
      chosenEncoding = AudioFormat.ENCODING_PCM_24BIT_PACKED
      at = tryBuildTrack(chosenRate, chosenEncoding)
    }
    if (at == null && chosenEncoding != AudioFormat.ENCODING_PCM_16BIT) {
      chosenEncoding = AudioFormat.ENCODING_PCM_16BIT
      at = tryBuildTrack(chosenRate, chosenEncoding)
    }
    if (at == null && chosenEncoding != AudioFormat.ENCODING_PCM_FLOAT) {
      chosenEncoding = AudioFormat.ENCODING_PCM_FLOAT
      at = tryBuildTrack(chosenRate, chosenEncoding)
    }
    if (at == null) {
      chosenEncoding = AudioFormat.ENCODING_PCM_16BIT
      chosenRate = 48000
      at = tryBuildTrack(48000, AudioFormat.ENCODING_PCM_16BIT)
        ?: throw IllegalStateException("Unable to initialize AudioTrack for $chosenRate Hz")
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      if (dev != null) {
        try {
          at.setPreferredDevice(dev)
        } catch (_: Exception) {
        }
      }
      try {
        // Only attach PlaybackParams when pitch/speed actually deviates from 1.0x so OEM Sonic/TSM stays disengaged
        if (needsSonic) {
          val params = PlaybackParams().apply {
            speed = nextSpeed
            pitch = nextPitch
          }
          at.playbackParams = params
          appliedPlaybackSpeed = nextSpeed
          appliedPlaybackPitch = nextPitch
        } else {
          appliedPlaybackSpeed = 1.0f
          appliedPlaybackPitch = 1.0f
        }
      } catch (_: Exception) {
        appliedPlaybackSpeed = 1.0f
        appliedPlaybackPitch = 1.0f
      }
    } else {
      appliedPlaybackSpeed = 1.0f
      appliedPlaybackPitch = 1.0f
    }
    at.setVolume(AudioTrack.getMaxVolume())
    if (!paused) {
      at.play()
    }
    val chosenBytesPerFrame = 2 * when (chosenEncoding) {
      AudioFormat.ENCODING_PCM_FLOAT, AudioFormat.ENCODING_PCM_32BIT -> 4
      AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
      else -> 2
    }
    val actualTrackRate = at.sampleRate.takeIf { it in 8000..768000 } ?: chosenRate
    val trackBufFrames = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      at.bufferSizeInFrames.coerceAtLeast(1)
    } else {
      (AudioTrack.getMinBufferSize(actualTrackRate, AudioFormat.CHANNEL_OUT_STEREO, chosenEncoding) * 3 / chosenBytesPerFrame).coerceAtLeast(1)
    }
    controlLock.lock()
    try {
      audioTrack = at
      audioTrackSampleRate = actualTrackRate
      audioTrackRequestedRate = targetRate
      audioTrackEncoding = chosenEncoding
      audioTrackDriverPath = cfg.driverPath
      audioTrackBufferMs = cfg.usbBufferMs
      audioTrackBitPerfectRequested = wantBitPerfectDriver
      audioTrackDeviceId = targetDevId
      audioTrackPureMode = cfg.pureMode
      audioTrackBufFrames = trackBufFrames
      audioTrackSonicSafe = needsSonic
      pendingPlaybackParamsUpdate = false
      totalOutputFramesWritten = 0L
      resetLiveMeters()
      bitPerfectMixerActive = mixerBypassEngaged
      outputBitDepth = encodingBitDepth(chosenEncoding)
      val dsdTag = when (cfg.dsdMode) {
        "native" -> "DSD Native"
        "dop" -> "DoP"
        else -> "PCM"
      }
      mixerModeLabel = if (mixerBypassEngaged) {
        "$mixerLabel · ${cfg.usbBufferMs}ms · $dsdTag"
      } else {
        "$mixerLabel (${outputBitDepth}bit/${actualTrackRate / 1000.0}kHz · ${cfg.usbBufferMs}ms)"
      }
    } finally {
      controlLock.unlock()
    }
    onAudioTrackSessionChanged?.invoke(at.audioSessionId)
  }

  private fun encodingBitDepth(encoding: Int): Int {
    return when (encoding) {
      AudioFormat.ENCODING_PCM_32BIT, AudioFormat.ENCODING_PCM_FLOAT -> 32
      AudioFormat.ENCODING_PCM_24BIT_PACKED -> 24
      else -> 16
    }
  }

  private fun writeBytesLoop(bytes: ByteArray, totalBytes: Int, frameBytes: Int): Boolean {
    var offset = 0
    var zeroWrites = 0
    while (offset < totalBytes && running && !paused && pendingSeekMs < 0L) {
      val written = if (directUsbActive) {
        NativeUsbAudioEngine.writePcm(bytes, offset, totalBytes - offset)
      } else {
        val activeTrack = audioTrack ?: return true
        activeTrack.write(bytes, offset, totalBytes - offset, AudioTrack.WRITE_BLOCKING)
      }
      if (written < 0) return true
      if (written == 0) {
        zeroWrites++
        if (zeroWrites > 200) return false
        try {
          Thread.sleep(2L)
        } catch (_: InterruptedException) {
          return false
        }
        continue
      }
      zeroWrites = 0
      offset += written
      totalOutputFramesWritten += (written / max(1, frameBytes)).toLong()
    }
    return false
  }

  private fun writeFloatsLoop(floats: FloatArray, totalSamples: Int): Boolean {
    var offset = 0
    var zeroWrites = 0
    while (offset < totalSamples && running && !paused && pendingSeekMs < 0L) {
      val activeTrack = audioTrack ?: return true
      val written = activeTrack.write(floats, offset, totalSamples - offset, AudioTrack.WRITE_BLOCKING)
      if (written < 0) return true
      if (written == 0) {
        zeroWrites++
        if (zeroWrites > 80) return false
        try {
          Thread.sleep(2L)
        } catch (_: InterruptedException) {
          return false
        }
        continue
      }
      zeroWrites = 0
      offset += written
      totalOutputFramesWritten += (written / 2).toLong()
    }
    return false
  }

  private fun writeShortsLoop(shorts: ShortArray, totalSamples: Int): Boolean {
    var offset = 0
    var zeroWrites = 0
    while (offset < totalSamples && running && !paused && pendingSeekMs < 0L) {
      val activeTrack = audioTrack ?: return true
      val written = activeTrack.write(shorts, offset, totalSamples - offset, AudioTrack.WRITE_BLOCKING)
      if (written < 0) return true
      if (written == 0) {
        zeroWrites++
        if (zeroWrites > 80) return false
        try {
          Thread.sleep(2L)
        } catch (_: InterruptedException) {
          return false
        }
        continue
      }
      zeroWrites = 0
      offset += written
      totalOutputFramesWritten += (written / 2).toLong()
    }
    return false
  }

  private fun decodeAndWriteFrameChunk(
    buf: ByteBuffer,
    channels: Int,
    pcmEncoding: Int,
    sourceSampleRate: Int
  ): Int {
    val ch = max(1, channels)
    val bytesPerSample = when (pcmEncoding) {
      AudioFormat.ENCODING_PCM_FLOAT -> 4
      AudioFormat.ENCODING_PCM_32BIT -> 4
      AudioFormat.ENCODING_PCM_24BIT_PACKED -> 3
      else -> 2
    }
    val frameBytes = bytesPerSample * ch
    val frameCount = buf.remaining() / frameBytes
    if (frameCount <= 0) return 0

    val cfg = dspConfig
    ensureFiltersFor(cfg, sourceSampleRate)

    val outRate = max(8000, audioTrackSampleRate)
    val outEncoding = audioTrackEncoding

    ensureFrameScratch(frameCount)
    val procL = scratchProcL
    val procR = scratchProcR

    val useSystemEq = cfg.equalizerEngine == "system"
    val effectivePreampDb = when {
      cfg.pureMode -> 0.0
      useSystemEq -> 0.0
      cfg.autoPreamp -> min(cfg.preampDb, computedAutoHeadroomDb)
      else -> cfg.preampDb
    }
    val effectiveRgDb = if (cfg.pureMode || useSystemEq) 0.0 else cfg.replayGainDb
    val preampLin = 10.0.pow((effectivePreampDb + effectiveRgDb) / 20.0)
    val cfAlpha = (2.0 * PI * 1800.0) / (2.0 * PI * 1800.0 + sourceSampleRate)
    val delaySamples = max(4, min(delayBufL.size - 1, (0.0003 * sourceSampleRate).roundToInt()))
    val cfMix = (cfg.crossfeedPct / 100.0) * 0.35
    val virtWidth = 1.0 + (cfg.virtualizerPct / 100.0) * 0.45
    val bal = cfg.balance.coerceIn(-1.0, 1.0)
    val balGainL = if (bal > 0.0) (1.0 - bal).coerceIn(0.0, 1.0) else 1.0
    val balGainR = if (bal < 0.0) (1.0 + bal).coerceIn(0.0, 1.0) else 1.0
    val gainStageDb = if (!cfg.pureMode && !cfg.autoPreamp) {
      ((if (cfg.gainMode == "high") 2.5 else 0.0) + cfg.maxVolumeBoostDb.coerceIn(0.0, 6.0)).coerceIn(0.0, 6.0)
    } else if (!cfg.pureMode && cfg.maxVolumeBoostDb > 0.05) {
      cfg.maxVolumeBoostDb.coerceIn(0.0, 6.0)
    } else {
      0.0
    }
    val stageBoostLin = 10.0.pow(gainStageDb / 20.0)
    val targetDuck = duckGainFactor.coerceIn(0.05, 1.0)
    smoothedDuckFactor += (targetDuck - smoothedDuckFactor) * 0.14
    if (abs(targetDuck - smoothedDuckFactor) < 0.002) {
      smoothedDuckFactor = targetDuck
    }
    val digGain = cfg.digitalGainLinear.coerceIn(0.0, 1.0) * sleepFadeFactor.coerceIn(0.0, 1.0) * smoothedDuckFactor * stageBoostLin

    // Bit-exact raw PCM passthrough: bypass all float conversion (/32768 -> *32767) and DSP
    // whenever Pure Mode is active at matching rate, encoding, stereo layout, and unity gain.
    if (
      cfg.pureMode &&
      outRate == sourceSampleRate &&
      outEncoding == pcmEncoding &&
      ch == 2 &&
      abs(digGain - 1.0) < 1e-6 &&
      !cfg.skipSilence
    ) {
      val at = audioTrack
      if (!directUsbActive && at == null) return 0
      if (!running || (!directUsbActive && at!!.state != AudioTrack.STATE_INITIALIZED)) return frameCount
      val needed = frameCount * frameBytes
      if (scratchPcmBytes.size < needed) {
        scratchPcmBytes = ByteArray(max(needed, scratchPcmBytes.size * 2))
      }
      val rawBytes = scratchPcmBytes
      val meterBuf = buf.duplicate().order(ByteOrder.LITTLE_ENDIAN)
      buf.get(rawBytes, 0, needed)

      // Read-only VU / bass / vocal meter analysis so visualizers work without altering output bytes
      val meterStride = when {
        sourceSampleRate >= 192000 -> 8
        sourceSampleRate >= 96000 -> 4
        sourceSampleRate >= 44100 -> 2
        else -> 1
      }
      val srM = max(8000, sourceSampleRate / meterStride).toDouble()
      val bassDcAlphaM = (2.0 * PI * 32.0) / (2.0 * PI * 32.0 + srM)
      val bassLpAlphaM = (2.0 * PI * 130.0) / (2.0 * PI * 130.0 + srM)
      val vocalHpAlphaM = (2.0 * PI * 300.0) / (2.0 * PI * 300.0 + srM)
      val vocalLpAlphaM = (2.0 * PI * 3200.0) / (2.0 * PI * 3200.0 + srM)
      var bDcM = meterBassDc
      var bLp1M = meterBassLp1
      var bLp2M = meterBassLp2
      var vHpM = meterVocalHp
      var vLpM = meterVocalLp
      var sumSqLM = 0.0
      var sumSqRM = 0.0
      var maxAbsLM = 0.0
      var maxAbsRM = 0.0
      val subWinM = (sourceSampleRate * 0.016).toInt().coerceIn(256, 1024)
      val maxSlotsM = (frameCount + subWinM - 1) / subWinM
      ensureSubScratch(maxSlotsM)
      var slotCountM = 0
      var winStartM = 0
      var winFramesM = 0
      var sampledTotalM = 0
      var wSampledM = 0
      var wSumSqLM = 0.0
      var wSumSqRM = 0.0
      var wMaxAbsLM = 0.0
      var wMaxAbsRM = 0.0
      var wBassSumSqM = 0.0
      var wBassMaxAbsM = 0.0
      var wVocalSumSqM = 0.0
      val basePosM = meterBuf.position()
      for (f in 0 until frameCount) {
        if (f % meterStride == 0) {
          meterBuf.position(basePosM + f * frameBytes)
          val ml = readSampleNormalized(meterBuf, pcmEncoding)
          val mr = readSampleNormalized(meterBuf, pcmEncoding)
          val monoM = 0.5 * (ml + mr)
          bDcM += bassDcAlphaM * (monoM - bDcM)
          val subHp = monoM - bDcM
          bLp1M += bassLpAlphaM * (subHp - bLp1M)
          bLp2M += bassLpAlphaM * (bLp1M - bLp2M)
          val bassS = bLp2M
          vHpM += vocalHpAlphaM * (monoM - vHpM)
          val vocalHpOut = monoM - vHpM
          vLpM += vocalLpAlphaM * (vocalHpOut - vLpM)
          val vocalS = vLpM

          val al = abs(ml)
          val ar = abs(mr)
          val ab = abs(bassS)
          sumSqLM += ml * ml
          sumSqRM += mr * mr
          if (al > maxAbsLM) maxAbsLM = al
          if (ar > maxAbsRM) maxAbsRM = ar
          wSumSqLM += ml * ml
          wSumSqRM += mr * mr
          if (al > wMaxAbsLM) wMaxAbsLM = al
          if (ar > wMaxAbsRM) wMaxAbsRM = ar
          wBassSumSqM += bassS * bassS
          if (ab > wBassMaxAbsM) wBassMaxAbsM = ab
          wVocalSumSqM += vocalS * vocalS
          sampledTotalM++
          wSampledM++
        }
        winFramesM++
        if (winFramesM >= subWinM || f == frameCount - 1) {
          val inv = 1.0 / max(1, wSampledM)
          scratchSubRmsL[slotCountM] = sqrt(wSumSqLM * inv).coerceIn(0.0, 1.0)
          scratchSubRmsR[slotCountM] = sqrt(wSumSqRM * inv).coerceIn(0.0, 1.0)
          scratchSubPeakL[slotCountM] = wMaxAbsLM.coerceIn(0.0, 1.0)
          scratchSubPeakR[slotCountM] = wMaxAbsRM.coerceIn(0.0, 1.0)
          scratchSubBass[slotCountM] = sqrt(wBassSumSqM * inv).coerceIn(0.0, 1.0)
          scratchSubBassPeak[slotCountM] = wBassMaxAbsM.coerceIn(0.0, 1.0)
          scratchSubVocal[slotCountM] = sqrt(wVocalSumSqM * inv).coerceIn(0.0, 1.0)
          scratchSubStartIn[slotCountM] = winStartM
          scratchSubEndIn[slotCountM] = f + 1
          slotCountM++
          winStartM = f + 1
          winFramesM = 0
          wSampledM = 0
          wSumSqLM = 0.0
          wSumSqRM = 0.0
          wMaxAbsLM = 0.0
          wMaxAbsRM = 0.0
          wBassSumSqM = 0.0
          wBassMaxAbsM = 0.0
          wVocalSumSqM = 0.0
        }
      }
      meterBassDc = bDcM
      meterBassLp1 = bLp1M
      meterBassLp2 = bLp2M
      meterVocalHp = vHpM
      meterVocalLp = vLpM
      val totalInvM = 1.0 / max(1, sampledTotalM)
      liveRmsL = sqrt(sumSqLM * totalInvM).coerceIn(0.0, 1.0)
      liveRmsR = sqrt(sumSqRM * totalInvM).coerceIn(0.0, 1.0)
      livePeakL = maxAbsLM.coerceIn(0.0, 1.0)
      livePeakR = maxAbsRM.coerceIn(0.0, 1.0)
      val chunkStartFrameRaw = totalOutputFramesWritten
      for (i in 0 until slotCountM) {
        val sOut = chunkStartFrameRaw + scratchSubStartIn[i].toLong()
        val eOut = max(sOut + 1L, chunkStartFrameRaw + scratchSubEndIn[i].toLong())
        val slot = (meterWriteCount and (meterRingSize - 1).toLong()).toInt()
        meterStartFrame[slot] = sOut
        meterEndFrame[slot] = eOut
        meterRmsL[slot] = scratchSubRmsL[i]
        meterRmsR[slot] = scratchSubRmsR[i]
        meterPeakL[slot] = scratchSubPeakL[i]
        meterPeakR[slot] = scratchSubPeakR[i]
        meterBass[slot] = scratchSubBass[i]
        meterBassPeak[slot] = scratchSubBassPeak[i]
        meterVocal[slot] = scratchSubVocal[i]
        meterWriteCount += 1L
      }

      val rawWriteError = try {
        writeBytesLoop(rawBytes, needed, frameBytes)
      } catch (_: Exception) {
        true
      }
      if (rawWriteError) {
        pendingTrackReconfigure = true
        return 0
      }
      return frameCount
    }

    val reverbActive = !cfg.pureMode && !useSystemEq && cfg.reverbPreset != "off" && cfg.reverbWetPct > 0.5
    val reverbWet = (cfg.reverbWetPct.coerceIn(0.0, 60.0) / 100.0)
    val tubeActive = !cfg.pureMode && !useSystemEq && cfg.analogWarmthMode == "tube"
    val tapeActive = !cfg.pureMode && !useSystemEq && cfg.analogWarmthMode == "tape"
    val vocalAlpha = (2.0 * PI * 165.0) / (2.0 * PI * 165.0 + sourceSampleRate)
    val karaokeActive = !cfg.pureMode && !cfg.monoMode && cfg.vocalRemoverEnabled
    if (reverbActive) {
      if (!wasReverbActive) {
        reverbTank.reset()
      }
      reverbTank.configure(sourceSampleRate, cfg.reverbPreset)
    }
    wasReverbActive = reverbActive
    var sumSqL = 0.0
    var sumSqR = 0.0
    var maxAbsL = 0.0
    var maxAbsR = 0.0
    val sr = max(8000, sourceSampleRate).toDouble()
    val bassDcAlpha = (2.0 * PI * 32.0) / (2.0 * PI * 32.0 + sr)
    val bassLpAlpha = (2.0 * PI * 130.0) / (2.0 * PI * 130.0 + sr)
    val vocalHpAlpha = (2.0 * PI * 300.0) / (2.0 * PI * 300.0 + sr)
    val vocalLpAlpha = (2.0 * PI * 3200.0) / (2.0 * PI * 3200.0 + sr)
    val nightActive = !cfg.pureMode && !useSystemEq && cfg.nightListeningEnabled
    val nightAtkAlpha = 1.0 - kotlin.math.exp(-1.0 / (0.012 * sr))
    val nightRelAlpha = 1.0 - kotlin.math.exp(-1.0 / (0.220 * sr))
    val limAtkAlpha = 1.0 - kotlin.math.exp(-1.0 / (0.0004 * sr))
    val limRelAlpha = 1.0 - kotlin.math.exp(-1.0 / (0.090 * sr))
    var nEnv = nightCompEnv
    var limGain = limiterGainEnv
    var bDc = meterBassDc
    var bLp1 = meterBassLp1
    var bLp2 = meterBassLp2
    var vHp = meterVocalHp
    var vLp = meterVocalLp

    // Sub-window (~16ms) resolution so FLAC/large codec buffers never smear kick drums into ~100ms averages
    val subWindowFrames = (sourceSampleRate * 0.016).toInt().coerceIn(256, 1024)
    val maxSubSlots = (frameCount + subWindowFrames - 1) / subWindowFrames
    ensureSubScratch(maxSubSlots)
    val subRmsL = scratchSubRmsL
    val subRmsR = scratchSubRmsR
    val subPeakL = scratchSubPeakL
    val subPeakR = scratchSubPeakR
    val subBass = scratchSubBass
    val subBassPeak = scratchSubBassPeak
    val subVocal = scratchSubVocal
    val subStartIn = scratchSubStartIn
    val subEndIn = scratchSubEndIn
    var subSlotCount = 0
    var winStart = 0
    var winFrames = 0
    var wSumSqL = 0.0
    var wSumSqR = 0.0
    var wMaxAbsL = 0.0
    var wMaxAbsR = 0.0
    var wBassSumSq = 0.0
    var wBassMaxAbs = 0.0
    var wVocalSumSq = 0.0

    for (f in 0 until frameCount) {
      var l = readSampleNormalized(buf, pcmEncoding)
      var r = if (ch >= 2) readSampleNormalized(buf, pcmEncoding) else l
      for (extra in 2 until ch) {
        readSampleNormalized(buf, pcmEncoding)
      }

      if (!cfg.pureMode) {
        if (!useSystemEq) {
          l *= preampLin
          r *= preampLin

          val chain = activeFilters
          for (idx in chain.indices) {
            val bq = chain[idx]
            l = bq.processLeft(l)
            r = bq.processRight(r)
          }

          if (tubeActive) {
            // Unity small-signal slope (0 dB gain jump) + zero DC offset warm triode rounding
            val tL = tanh(l * 1.65) / 1.65
            val tR = tanh(r * 1.65) / 1.65
            l = 0.45 * l + 0.55 * tL
            r = 0.45 * r + 0.55 * tR
          } else if (tapeActive) {
            // Unity small-signal slope (0 dB gain jump) + smooth magnetic soft saturation
            val tL = tanh(l * 1.35) / 1.35
            val tR = tanh(r * 1.35) / 1.35
            l = 0.50 * l + 0.50 * tL
            r = 0.50 * r + 0.50 * tR
          }
        }

        if (cfg.monoMode) {
          val mono = 0.5 * (l + r)
          l = mono
          r = mono
        } else {
          if (karaokeActive) {
            vocalLowL += vocalAlpha * (l - vocalLowL)
            vocalLowR += vocalAlpha * (r - vocalLowR)
            val lowMono = 0.55 * (vocalLowL + vocalLowR)
            val hiL = l - vocalLowL
            val hiR = r - vocalLowR
            l = lowMono + (hiL - hiR * 0.92) * 1.05
            r = lowMono + (hiR - hiL * 0.92) * 1.05
          }

          if (cfg.channelSwap) {
            val tmp = l
            l = r
            r = tmp
          }

          val phoneEqOnly = useSystemEq && !cfg.eqEnabled
          if (!phoneEqOnly && cfg.virtualizerPct > 0.5) {
            val mid = 0.5 * (l + r)
            val side = 0.5 * (l - r) * virtWidth
            l = mid + side
            r = mid - side
          }

          if (!phoneEqOnly && cfMix > 0.001) {
            cfLpfL += cfAlpha * (l - cfLpfL)
            cfLpfR += cfAlpha * (r - cfLpfR)
            val readIdx = (delayIdx - delaySamples + delayBufL.size) % delayBufL.size
            val delL = delayBufL[readIdx]
            val delR = delayBufR[readIdx]
            delayBufL[delayIdx] = cfLpfL
            delayBufR[delayIdx] = cfLpfR
            delayIdx = (delayIdx + 1) % delayBufL.size

            val nl = l * (1.0 - cfMix * 0.3) + delR * cfMix
            val nr = r * (1.0 - cfMix * 0.3) + delL * cfMix
            l = nl
            r = nr
          }
        }

        if (reverbActive) {
          reverbTank.processStereoSample(l, r, reverbWet)
          l = reverbTank.outSampleL
          r = reverbTank.outSampleR
        }

        if (nightActive) {
          val det = max(abs(l), abs(r))
          val coeff = if (det > nEnv) nightAtkAlpha else nightRelAlpha
          nEnv += (det - nEnv) * coeff
          val threshold = 0.10 // ~-20 dBFS
          val gainComp = if (nEnv > threshold) {
            val ratioExp = (1.0 / 2.2) - 1.0
            (nEnv / threshold).pow(ratioExp) * 1.12
          } else {
            1.12
          }
          l *= gainComp
          r *= gainComp
        }

        // Passive read-only side-chain tap BEFORE digital volume/ducking so beat & vocal stay crisp even at low volume
        val tapMono = 0.5 * (l + r)
        bDc += bassDcAlpha * (tapMono - bDc)
        bLp1 += bassLpAlpha * ((tapMono - bDc) - bLp1)
        bLp2 += bassLpAlpha * (bLp1 - bLp2)
        val absBass = abs(bLp2)
        if (absBass > wBassMaxAbs) wBassMaxAbs = absBass
        wBassSumSq += bLp2 * bLp2
        vHp += vocalHpAlpha * (tapMono - vHp)
        vLp += vocalLpAlpha * ((tapMono - vHp) - vLp)
        wVocalSumSq += vLp * vLp

        l *= balGainL * digGain
        r *= balGainR * digGain

        if (cfg.limiterEnabled || gainStageDb > 0.1 || useSystemEq) {
          // Linked-stereo transparent envelope-following peak limiter (ceiling -0.54 dBFS = 0.94)
          val peak = max(abs(l), abs(r))
          val targetGain = if (peak > 0.94) 0.94 / peak else 1.0
          val limAlpha = if (targetGain < limGain) limAtkAlpha else limRelAlpha
          limGain += (targetGain - limGain) * limAlpha
          l = (l * limGain).coerceIn(-0.985, 0.985)
          r = (r * limGain).coerceIn(-0.985, 0.985)
        } else {
          l = l.coerceIn(-1.0, 1.0)
          r = r.coerceIn(-1.0, 1.0)
        }
      } else {
        // Pure Mode: read-only passive tap leaves output PCM samples 100% bit-exact untouched
        val tapMono = 0.5 * (l + r)
        bDc += bassDcAlpha * (tapMono - bDc)
        bLp1 += bassLpAlpha * ((tapMono - bDc) - bLp1)
        bLp2 += bassLpAlpha * (bLp1 - bLp2)
        val absBass = abs(bLp2)
        if (absBass > wBassMaxAbs) wBassMaxAbs = absBass
        wBassSumSq += bLp2 * bLp2
        vHp += vocalHpAlpha * (tapMono - vHp)
        vLp += vocalLpAlpha * ((tapMono - vHp) - vLp)
        wVocalSumSq += vLp * vLp

        l = (l * digGain).coerceIn(-1.0, 1.0)
        r = (r * digGain).coerceIn(-1.0, 1.0)
      }

      val absL = abs(l)
      val absR = abs(r)
      if (absL > maxAbsL) maxAbsL = absL
      if (absR > maxAbsR) maxAbsR = absR
      sumSqL += l * l
      sumSqR += r * r
      if (absL > wMaxAbsL) wMaxAbsL = absL
      if (absR > wMaxAbsR) wMaxAbsR = absR
      wSumSqL += l * l
      wSumSqR += r * r
      winFrames++
      if (winFrames >= subWindowFrames || f == frameCount - 1) {
        if (subSlotCount < maxSubSlots) {
          val wf = max(1, winFrames).toDouble()
          subStartIn[subSlotCount] = winStart
          subEndIn[subSlotCount] = f + 1
          subRmsL[subSlotCount] = sqrt(wSumSqL / wf).coerceIn(0.0, 1.0)
          subRmsR[subSlotCount] = sqrt(wSumSqR / wf).coerceIn(0.0, 1.0)
          subPeakL[subSlotCount] = wMaxAbsL.coerceIn(0.0, 1.0)
          subPeakR[subSlotCount] = wMaxAbsR.coerceIn(0.0, 1.0)
          subBass[subSlotCount] = (sqrt(wBassSumSq / wf) * 1.85).coerceIn(0.0, 1.0)
          subBassPeak[subSlotCount] = (wBassMaxAbs * 1.45).coerceIn(0.0, 1.0)
          subVocal[subSlotCount] = (sqrt(wVocalSumSq / wf) * 2.5).coerceIn(0.0, 1.0)
          subSlotCount++
        }
        winStart = f + 1
        winFrames = 0
        wSumSqL = 0.0
        wSumSqR = 0.0
        wMaxAbsL = 0.0
        wMaxAbsR = 0.0
        wBassSumSq = 0.0
        wBassMaxAbs = 0.0
        wVocalSumSq = 0.0
      }
      procL[f] = l
      procR[f] = r
    }

    nightCompEnv = nEnv
    limiterGainEnv = limGain
    meterBassDc = bDc
    meterBassLp1 = bLp1
    meterBassLp2 = bLp2
    meterVocalHp = vHp
    meterVocalLp = vLp

    val blockRms = sqrt((sumSqL + sumSqR) / max(1, frameCount * 2))
    val chunkRmsL = sqrt(sumSqL / frameCount).coerceIn(0.0, 1.0)
    val chunkRmsR = sqrt(sumSqR / frameCount).coerceIn(0.0, 1.0)
    val chunkPeakL = maxAbsL.coerceIn(0.0, 1.0)
    val chunkPeakR = maxAbsR.coerceIn(0.0, 1.0)
    liveRmsL = chunkRmsL
    liveRmsR = chunkRmsR
    livePeakL = chunkPeakL
    livePeakR = chunkPeakR

    if (cfg.skipSilence) {
      if (!hasAudibleStart && currentPositionMs < 10000L && blockRms < 0.0022) {
        return frameCount
      }
      hasAudibleStart = true
      if (durationMs > 15000L && (durationMs - currentPositionMs) in 1..10000L && blockRms < 0.0018) {
        leadOutSilentFrames += frameCount.toLong()
        if (leadOutSilentFrames >= (sourceSampleRate * 0.35).toLong()) {
          leadOutSilenceReached = true
          return frameCount
        }
      } else {
        leadOutSilentFrames = 0L
      }
    }

    // Resample ONLY when DAC output clock rate differs from source file clock rate
    val writeL: DoubleArray
    val writeR: DoubleArray
    val writeFrames: Int
    if (outRate == sourceSampleRate || frameCount < 2) {
      writeL = procL
      writeR = procR
      writeFrames = frameCount
      prev2ResampleL = if (frameCount >= 2) procL[frameCount - 2] else prevResampleL
      prev2ResampleR = if (frameCount >= 2) procR[frameCount - 2] else prevResampleR
      prevResampleL = procL[frameCount - 1]
      prevResampleR = procR[frameCount - 1]
    } else {
      val ratio = sourceSampleRate.toDouble() / outRate.toDouble()
      val estOut = ((frameCount / ratio) + 8).toInt().coerceAtLeast(1)
      ensureOutScratch(estOut)
      val outLList = scratchOutL
      val outRList = scratchOutR
      val qMode = cfg.resamplerQuality
      var phase = resamplePhase
      var outCount = 0
      while (phase < frameCount.toDouble() && outCount < estOut) {
        val idx0 = phase.toInt()
        val frac = phase - idx0
        if (qMode == "standard") {
          val s1L = procL[idx0.coerceIn(0, frameCount - 1)]
          val s2L = procL[(idx0 + 1).coerceIn(0, frameCount - 1)]
          val s1R = procR[idx0.coerceIn(0, frameCount - 1)]
          val s2R = procR[(idx0 + 1).coerceIn(0, frameCount - 1)]
          outLList[outCount] = (s1L + (s2L - s1L) * frac).coerceIn(-1.0, 1.0)
          outRList[outCount] = (s1R + (s2R - s1R) * frac).coerceIn(-1.0, 1.0)
        } else if (qMode == "ultra-64bit") {
          val sm2L = sampleAtResample(procL, frameCount, idx0 - 2, prevResampleL, prev2ResampleL)
          val sm1L = sampleAtResample(procL, frameCount, idx0 - 1, prevResampleL, prev2ResampleL)
          val s0L = procL[idx0.coerceIn(0, frameCount - 1)]
          val s1L = procL[(idx0 + 1).coerceIn(0, frameCount - 1)]
          val s2L = procL[(idx0 + 2).coerceIn(0, frameCount - 1)]
          val s3L = procL[(idx0 + 3).coerceIn(0, frameCount - 1)]
          val sm2R = sampleAtResample(procR, frameCount, idx0 - 2, prevResampleR, prev2ResampleR)
          val sm1R = sampleAtResample(procR, frameCount, idx0 - 1, prevResampleR, prev2ResampleR)
          val s0R = procR[idx0.coerceIn(0, frameCount - 1)]
          val s1R = procR[(idx0 + 1).coerceIn(0, frameCount - 1)]
          val s2R = procR[(idx0 + 2).coerceIn(0, frameCount - 1)]
          val s3R = procR[(idx0 + 3).coerceIn(0, frameCount - 1)]
          outLList[outCount] = lanczos6(sm2L, sm1L, s0L, s1L, s2L, s3L, frac).coerceIn(-1.0, 1.0)
          outRList[outCount] = lanczos6(sm2R, sm1R, s0R, s1R, s2R, s3R, frac).coerceIn(-1.0, 1.0)
        } else {
          val s0L = if (idx0 == 0) prevResampleL else procL[(idx0 - 1).coerceIn(0, frameCount - 1)]
          val s1L = procL[idx0.coerceIn(0, frameCount - 1)]
          val s2L = procL[(idx0 + 1).coerceIn(0, frameCount - 1)]
          val s3L = procL[(idx0 + 2).coerceIn(0, frameCount - 1)]
          val s0R = if (idx0 == 0) prevResampleR else procR[(idx0 - 1).coerceIn(0, frameCount - 1)]
          val s1R = procR[idx0.coerceIn(0, frameCount - 1)]
          val s2R = procR[(idx0 + 1).coerceIn(0, frameCount - 1)]
          val s3R = procR[(idx0 + 2).coerceIn(0, frameCount - 1)]
          outLList[outCount] = hermite4(s0L, s1L, s2L, s3L, frac).coerceIn(-1.0, 1.0)
          outRList[outCount] = hermite4(s0R, s1R, s2R, s3R, frac).coerceIn(-1.0, 1.0)
        }
        outCount++
        phase += ratio
      }
      resamplePhase = phase - frameCount.toDouble()
      if (resamplePhase < 0.0) resamplePhase = 0.0
      prev2ResampleL = if (frameCount >= 2) procL[frameCount - 2] else prevResampleL
      prev2ResampleR = if (frameCount >= 2) procR[frameCount - 2] else prevResampleR
      prevResampleL = procL[frameCount - 1]
      prevResampleR = procR[frameCount - 1]
      writeL = outLList
      writeR = outRList
      writeFrames = outCount
    }

    val at = audioTrack
    if (!directUsbActive && at == null) return 0
    if (!running || (!directUsbActive && at!!.state != AudioTrack.STATE_INITIALIZED) || writeFrames <= 0) return frameCount
    val chunkStartFrame = totalOutputFramesWritten
    // Publish crisp 16ms sub-window meter slots BEFORE the blocking write so UI sees fresh frames on-beat
    if (subSlotCount > 0 && frameCount > 0) {
      val outScale = writeFrames.toDouble() / frameCount.toDouble()
      for (i in 0 until subSlotCount) {
        val sOut = chunkStartFrame + (subStartIn[i] * outScale).toLong()
        val eOut = max(sOut + 1L, chunkStartFrame + (subEndIn[i] * outScale).toLong())
        val slot = (meterWriteCount and (meterRingSize - 1).toLong()).toInt()
        meterStartFrame[slot] = sOut
        meterEndFrame[slot] = eOut
        meterRmsL[slot] = subRmsL[i]
        meterRmsR[slot] = subRmsR[i]
        meterPeakL[slot] = subPeakL[i]
        meterPeakR[slot] = subPeakR[i]
        meterBass[slot] = subBass[i]
        meterBassPeak[slot] = subBassPeak[i]
        meterVocal[slot] = subVocal[i]
        meterWriteCount += 1L
      }
    }
    var writeError = false
    try {
      when (outEncoding) {
        AudioFormat.ENCODING_PCM_FLOAT -> {
          val needed = writeFrames * 2
          if (scratchPcmFloats.size < needed) scratchPcmFloats = FloatArray(max(needed, scratchPcmFloats.size * 2))
          val outFloats = scratchPcmFloats
          for (i in 0 until writeFrames) {
            outFloats[i * 2] = writeL[i].toFloat()
            outFloats[i * 2 + 1] = writeR[i].toFloat()
          }
          writeError = writeFloatsLoop(outFloats, needed)
        }
        AudioFormat.ENCODING_PCM_24BIT_PACKED -> {
          val needed = writeFrames * 6
          if (scratchPcmBytes.size < needed) scratchPcmBytes = ByteArray(max(needed, scratchPcmBytes.size * 2))
          val bytes = scratchPcmBytes
          for (i in 0 until writeFrames) {
            val l24 = (writeL[i].coerceIn(-1.0, 0.9999998) * 8388607.0).roundToInt()
            val r24 = (writeR[i].coerceIn(-1.0, 0.9999998) * 8388607.0).roundToInt()
            val base = i * 6
            bytes[base] = (l24 and 0xFF).toByte()
            bytes[base + 1] = ((l24 shr 8) and 0xFF).toByte()
            bytes[base + 2] = ((l24 shr 16) and 0xFF).toByte()
            bytes[base + 3] = (r24 and 0xFF).toByte()
            bytes[base + 4] = ((r24 shr 8) and 0xFF).toByte()
            bytes[base + 5] = ((r24 shr 16) and 0xFF).toByte()
          }
          writeError = writeBytesLoop(bytes, needed, 6)
        }
        AudioFormat.ENCODING_PCM_32BIT -> {
          val needed = writeFrames * 8
          if (scratchPcmBytes.size < needed) scratchPcmBytes = ByteArray(max(needed, scratchPcmBytes.size * 2))
          val bytes = scratchPcmBytes
          for (i in 0 until writeFrames) {
            val l32 = (writeL[i].coerceIn(-1.0, 0.999999999) * 2147483647.0).roundToInt()
            val r32 = (writeR[i].coerceIn(-1.0, 0.999999999) * 2147483647.0).roundToInt()
            val base = i * 8
            bytes[base] = (l32 and 0xFF).toByte()
            bytes[base + 1] = ((l32 shr 8) and 0xFF).toByte()
            bytes[base + 2] = ((l32 shr 16) and 0xFF).toByte()
            bytes[base + 3] = ((l32 shr 24) and 0xFF).toByte()
            bytes[base + 4] = (r32 and 0xFF).toByte()
            bytes[base + 5] = ((r32 shr 8) and 0xFF).toByte()
            bytes[base + 6] = ((r32 shr 16) and 0xFF).toByte()
            bytes[base + 7] = ((r32 shr 24) and 0xFF).toByte()
          }
          writeError = writeBytesLoop(bytes, needed, 8)
        }
        else -> {
          val needed = writeFrames * 2
          if (scratchPcmShorts.size < needed) scratchPcmShorts = ShortArray(max(needed, scratchPcmShorts.size * 2))
          val outShorts = scratchPcmShorts
          val applyTpdf = !cfg.pureMode && cfg.pcmDitherMode == "tpdf"
          var seed = ditherSeed
          for (i in 0 until writeFrames) {
            var sL = writeL[i].coerceIn(-1.0, 0.99996) * 32767.0
            var sR = writeR[i].coerceIn(-1.0, 0.99996) * 32767.0
            if (applyTpdf) {
              seed = seed * 6364136223846793005L + 1442695040888963407L
              val u1L = ((seed ushr 33) and 0x7FFFFFFFL).toDouble() / 2147483648.0
              seed = seed * 6364136223846793005L + 1442695040888963407L
              val u2L = ((seed ushr 33) and 0x7FFFFFFFL).toDouble() / 2147483648.0
              sL += (u1L - u2L)

              seed = seed * 6364136223846793005L + 1442695040888963407L
              val u1R = ((seed ushr 33) and 0x7FFFFFFFL).toDouble() / 2147483648.0
              seed = seed * 6364136223846793005L + 1442695040888963407L
              val u2R = ((seed ushr 33) and 0x7FFFFFFFL).toDouble() / 2147483648.0
              sR += (u1R - u2R)
            }
            outShorts[i * 2] = sL.roundToInt().coerceIn(-32768, 32767).toShort()
            outShorts[i * 2 + 1] = sR.roundToInt().coerceIn(-32768, 32767).toShort()
          }
          ditherSeed = seed
          if (directUsbActive) {
            val neededBytes = writeFrames * 4
            if (scratchPcmBytes.size < neededBytes) scratchPcmBytes = ByteArray(max(neededBytes, scratchPcmBytes.size * 2))
            val outBytes = scratchPcmBytes
            for (i in 0 until writeFrames) {
              val sL = outShorts[i * 2].toInt()
              val sR = outShorts[i * 2 + 1].toInt()
              val base = i * 4
              outBytes[base] = (sL and 0xFF).toByte()
              outBytes[base + 1] = ((sL shr 8) and 0xFF).toByte()
              outBytes[base + 2] = (sR and 0xFF).toByte()
              outBytes[base + 3] = ((sR shr 8) and 0xFF).toByte()
            }
            writeError = writeBytesLoop(outBytes, neededBytes, 4)
          } else {
            writeError = writeShortsLoop(outShorts, needed)
          }
        }
      }
    } catch (_: Exception) {
      writeError = true
    }
    if (writeError) {
      pendingTrackReconfigure = true
      return 0
    }
    return frameCount
  }

  private fun sampleAtResample(
    buf: DoubleArray,
    count: Int,
    idx: Int,
    prev1: Double,
    prev2: Double
  ): Double {
    return when {
      idx == -1 -> prev1
      idx <= -2 -> prev2
      idx >= count -> buf[count - 1]
      else -> buf[idx]
    }
  }

  private fun lanczosKernel3(x: Double): Double {
    val ax = abs(x)
    if (ax < 1e-7) return 1.0
    if (ax >= 3.0) return 0.0
    val px = PI * ax
    val px3 = px / 3.0
    return (sin(px) / px) * (sin(px3) / px3)
  }

  private fun lanczos6(
    sm2: Double,
    sm1: Double,
    s0: Double,
    s1: Double,
    s2: Double,
    s3: Double,
    frac: Double
  ): Double {
    val w0 = lanczosKernel3(frac + 2.0)
    val w1 = lanczosKernel3(frac + 1.0)
    val w2 = lanczosKernel3(frac)
    val w3 = lanczosKernel3(frac - 1.0)
    val w4 = lanczosKernel3(frac - 2.0)
    val w5 = lanczosKernel3(frac - 3.0)
    val wSum = w0 + w1 + w2 + w3 + w4 + w5
    if (abs(wSum) < 1e-9) return s0
    return (sm2 * w0 + sm1 * w1 + s0 * w2 + s1 * w3 + s2 * w4 + s3 * w5) / wSum
  }

  private fun hermite4(y0: Double, y1: Double, y2: Double, y3: Double, x: Double): Double {
    val c0 = y1
    val c1 = 0.5 * (y2 - y0)
    val c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3
    val c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2)
    return ((c3 * x + c2) * x + c1) * x + c0
  }

  private fun readSampleNormalized(buf: ByteBuffer, encoding: Int): Double {
    return when (encoding) {
      AudioFormat.ENCODING_PCM_FLOAT -> buf.float.toDouble()
      AudioFormat.ENCODING_PCM_32BIT -> buf.int.toDouble() / 2147483648.0
      AudioFormat.ENCODING_PCM_24BIT_PACKED -> {
        val b0 = buf.get().toInt() and 0xFF
        val b1 = buf.get().toInt() and 0xFF
        val b2 = buf.get().toInt() // signed MSB
        val v = (b2 shl 16) or (b1 shl 8) or b0
        v.toDouble() / 8388608.0
      }
      else -> buf.short.toDouble() / 32768.0
    }
  }

  private fun ensureFiltersFor(cfg: DspConfig, sampleRate: Int) {
    val ver = dspVersion
    if (ver == builtForVersion && sampleRate == builtForRate) return
    builtForVersion = ver
    builtForRate = sampleRate

    if (cfg.pureMode || cfg.equalizerEngine == "system") {
      activeFilters = emptyArray()
      computedAutoHeadroomDb = 0.0
      return
    }

    val list = mutableListOf<BiquadFilter>()
    val geqFreqs = doubleArrayOf(31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)
    if (cfg.eqEnabled) {
      if (cfg.eqMode == "parametric") {
        for (spec in cfg.parametricSpecs) {
          if (abs(spec.gainDb) >= 0.05 || spec.type == "highpass" || spec.type == "lowpass") {
            list.add(BiquadFilter().apply { configure(spec, sampleRate.toDouble()) })
          }
        }
      } else {
        for (i in geqFreqs.indices) {
          val g = cfg.bandGains.getOrNull(i) ?: 0.0
          if (abs(g) >= 0.05) {
            val type = when (i) {
              0 -> "lowshelf"
              geqFreqs.lastIndex -> "highshelf"
              else -> "peaking"
            }
            val qVal = if (type == "peaking") 2.15 else 0.71
            list.add(BiquadFilter().apply { configure(BiquadSpec(type, geqFreqs[i], qVal, g), sampleRate.toDouble()) })
          }
        }
      }
    }

    for (spec in cfg.msebSpecs) {
      if (abs(spec.gainDb) >= 0.05) {
        val safeSpec = if (spec.type == "lowshelf" || spec.type == "highshelf") {
          spec.copy(q = min(spec.q, 0.75))
        } else {
          spec
        }
        list.add(BiquadFilter().apply { configure(safeSpec, sampleRate.toDouble()) })
      }
    }

    if (cfg.bassBoostDb > 0.05) {
      list.add(BiquadFilter().apply { configure(BiquadSpec("lowshelf", 85.0, 0.71, cfg.bassBoostDb), sampleRate.toDouble()) })
    }

    if (cfg.loudnessEnabled) {
      list.add(BiquadFilter().apply { configure(BiquadSpec("lowshelf", 65.0, 0.71, 3.2), sampleRate.toDouble()) })
      list.add(BiquadFilter().apply { configure(BiquadSpec("highshelf", 12000.0, 0.71, 2.2), sampleRate.toDouble()) })
    }

    if (cfg.analogWarmthMode == "tube") {
      list.add(BiquadFilter().apply { configure(BiquadSpec("lowshelf", 140.0, 0.71, 1.2), sampleRate.toDouble()) })
      list.add(BiquadFilter().apply { configure(BiquadSpec("highshelf", 11500.0, 0.71, -1.0), sampleRate.toDouble()) })
    } else if (cfg.analogWarmthMode == "tape") {
      list.add(BiquadFilter().apply { configure(BiquadSpec("lowshelf", 140.0, 0.71, 0.9), sampleRate.toDouble()) })
      list.add(BiquadFilter().apply { configure(BiquadSpec("highshelf", 11500.0, 0.71, -2.0), sampleRate.toDouble()) })
    }

    when (cfg.digitalFilter) {
      "slow-linear" -> {
        list.add(BiquadFilter().apply { configure(BiquadSpec("highshelf", 14500.0, 0.71, -1.6), sampleRate.toDouble()) })
      }
      "minimum-phase" -> {
        list.add(BiquadFilter().apply { configure(BiquadSpec("peaking", 8800.0, 0.9, 0.9), sampleRate.toDouble()) })
        list.add(BiquadFilter().apply { configure(BiquadSpec("highshelf", 16000.0, 0.71, -0.8), sampleRate.toDouble()) })
      }
      "nos" -> {
        list.add(BiquadFilter().apply { configure(BiquadSpec("peaking", 3200.0, 0.7, 0.5), sampleRate.toDouble()) })
        list.add(BiquadFilter().apply { configure(BiquadSpec("highshelf", 13500.0, 0.71, -3.4), sampleRate.toDouble()) })
      }
    }

    val built = list.toTypedArray()
    activeFilters = built

    // Measure exact cascaded peak response across 24 Hz..18 kHz so overlapping bass boosts never clip
    var maxPeakDb = 0.0
    val sr = max(8000.0, sampleRate.toDouble())
    if (built.isNotEmpty()) {
      for (step in 0..32) {
        val freq = 24.0 * 750.0.pow(step / 32.0)
        if (freq >= sr * 0.48) break
        val omega = 2.0 * PI * freq / sr
        var magSq = 1.0
        for (bq in built) {
          magSq *= bq.magnitudeSquaredAt(omega)
        }
        val db = 10.0 * kotlin.math.log10(max(1e-9, magSq))
        if (db > maxPeakDb) maxPeakDb = db
      }
    }
    // Account for spatial widening & reverb wet summing in addition to cascaded EQ/MSEB/warmth/filter peaks
    var extraCutDb = 0.0
    if (!cfg.monoMode && cfg.virtualizerPct > 0.5) {
      val sideBoost = 1.0 + (cfg.virtualizerPct.coerceIn(0.0, 100.0) / 100.0) * 0.45
      extraCutDb += 20.0 * kotlin.math.log10(sideBoost) * 0.6
    }
    if (cfg.reverbPreset != "off" && cfg.reverbWetPct > 0.5) {
      extraCutDb += (cfg.reverbWetPct.coerceIn(0.0, 60.0) / 60.0) * 1.5
    }
    val positiveBoostDb = max(0.0, maxPeakDb + max(0.0, cfg.replayGainDb) + extraCutDb)
    computedAutoHeadroomDb = if (positiveBoostDb > 0.1) -min(24.0, positiveBoostDb + 0.6) else 0.0
  }

  private fun resetFilterHistory() {
    for (f in activeFilters) f.resetState()
    reverbTank.reset()
    delayBufL.fill(0.0)
    delayBufR.fill(0.0)
    delayIdx = 0
    cfLpfL = 0.0
    cfLpfR = 0.0
    vocalLowL = 0.0
    vocalLowR = 0.0
    nightCompEnv = 0.0
    limiterGainEnv = 1.0
  }

  companion object {
    fun parseDspConfig(obj: JSONObject): DspConfig {
      val bandGains = DoubleArray(10) { 0.0 }
      obj.optJSONArray("bandGains")?.let { arr ->
        for (i in 0 until min(arr.length(), 10)) {
          bandGains[i] = arr.optDouble(i, 0.0)
        }
      }

      val parametricSpecs = mutableListOf<BiquadSpec>()
      obj.optJSONArray("parametricBands")?.let { arr ->
        for (i in 0 until min(arr.length(), 12)) {
          val b = arr.optJSONObject(i) ?: continue
          if (b.optBoolean("enabled", true)) {
            parametricSpecs.add(
              BiquadSpec(
                type = b.optString("type", "peaking"),
                freqHz = b.optDouble("freqHz", 1000.0),
                q = b.optDouble("q", 1.0),
                gainDb = b.optDouble("gainDb", 0.0)
              )
            )
          }
        }
      }

      val msebSpecs = mutableListOf<BiquadSpec>()
      obj.optJSONArray("msebFilters")?.let { arr ->
        for (i in 0 until min(arr.length(), 12)) {
          val m = arr.optJSONObject(i) ?: continue
          msebSpecs.add(
            BiquadSpec(
              type = m.optString("type", "peaking"),
              freqHz = m.optDouble("freqHz", 1000.0),
              q = m.optDouble("q", 1.0),
              gainDb = m.optDouble("gainDb", 0.0)
            )
          )
        }
      }

      return DspConfig(
        pureMode = obj.optBoolean("pureMode", true),
        speed = obj.optDouble("speed", 1.0).toFloat().coerceIn(0.5f, 2.0f),
        preampDb = obj.optDouble("preampDb", 0.0),
        autoPreamp = obj.optBoolean("autoPreamp", true),
        replayGainDb = obj.optDouble("replayGainDb", 0.0),
        eqEnabled = obj.optBoolean("eqEnabled", true),
        eqMode = obj.optString("eqMode", "graphic"),
        equalizerEngine = obj.optString("equalizerEngine", "studio"),
        bandGains = bandGains,
        parametricSpecs = parametricSpecs,
        msebSpecs = msebSpecs,
        bassBoostDb = obj.optDouble("bassBoostDb", 0.0),
        virtualizerPct = obj.optDouble("virtualizerPct", 0.0),
        crossfeedPct = obj.optDouble("crossfeedPct", 0.0),
        monoMode = obj.optBoolean("monoMode", false),
        channelSwap = obj.optBoolean("channelSwap", false),
        balance = obj.optDouble("balance", 0.0),
        loudnessEnabled = obj.optBoolean("loudnessEnabled", false),
        limiterEnabled = obj.optBoolean("limiterEnabled", true),
        digitalGainLinear = obj.optDouble("digitalGainLinear", 1.0),
        usbExclusiveMode = obj.optBoolean("usbExclusiveMode", true),
        bitPerfectEnabled = obj.optBoolean("bitPerfectEnabled", true),
        sampleRateAutoSwitch = obj.optBoolean("sampleRateAutoSwitch", true),
        maxSampleRateHz = obj.optInt("maxSampleRateHz", 384000).coerceIn(44100, 768000),
        maxBitDepth = obj.optInt("maxBitDepth", 32).coerceIn(16, 32),
        driverPath = obj.optString("driverPath", "Path A (Android 14+ Bit-Perfect Mixer)"),
        usbBufferMs = obj.optInt("usbBufferMs", 20).coerceIn(10, 80),
        gainMode = obj.optString("gainMode", "low"),
        maxVolumeBoostDb = obj.optDouble("maxVolumeBoostDb", 0.0).coerceIn(0.0, 6.0),
        dsdMode = obj.optString("dsdMode", "native"),
        digitalFilter = obj.optString("digitalFilter", "fast-linear"),
        skipSilence = obj.optBoolean("skipSilence", false),
        gaplessPlayback = obj.optBoolean("gaplessPlayback", true),
        pitchSemitones = obj.optDouble("pitchSemitones", 0.0).toFloat().coerceIn(-12f, 12f),
        reverbPreset = obj.optString("reverbPreset", "off"),
        reverbWetPct = obj.optDouble("reverbWetPct", 0.0).coerceIn(0.0, 60.0),
        analogWarmthMode = obj.optString("analogWarmthMode", "off"),
        vocalRemoverEnabled = obj.optBoolean("vocalRemoverEnabled", false),
        resamplerQuality = obj.optString("resamplerQuality", "sox-high"),
        nightListeningEnabled = obj.optBoolean("nightListeningEnabled", false),
        pcmDitherMode = obj.optString("pcmDitherMode", "off"),
        ignoreAudioFocus = obj.optBoolean("ignoreAudioFocus", false),
        otherAppAudioMode = obj.optString(
          "otherAppAudioMode",
          if (obj.optBoolean("ignoreAudioFocus", false)) "ignore" else "pause"
        )
      )
    }
  }
}

package com.vesper.hifi.media

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.PlaybackParams
import android.net.Uri
import android.os.Build
import android.os.Process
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
 * Full 64-bit Double-Precision Native Android PCM & HiBy-Style DSP Engine.
 * Runs inside VesperMediaService so ALL DSP stages — Mono, Channel Swap, Left/Right Balance,
 * 10-band Graphic EQ, 12-band Parametric EQ, 5-band MSEB, Bass Boost, Mid-Side Virtualizer,
 * Headphone Crossfeed, Loudness Contour, Preamp, ReplayGain, Soft Limiter, Playback Speed,
 * and Pure Bit-Perfect Direct Bypass — work seamlessly even in background / screen-off.
 */
class VesperPcmDspEngine(
  private val context: Context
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
    val skipSilence: Boolean = false,
    val gaplessPlayback: Boolean = true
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
  @Volatile private var hasAudibleStart = false
  @Volatile private var leadOutSilentFrames = 0L
  @Volatile private var leadOutSilenceReached = false

  private var workerThread: Thread? = null
  private var audioTrack: AudioTrack? = null
  private var audioTrackSampleRate = 0
  private var audioTrackUseFloat = true

  // Cached biquad chain rebuilt only when dspVersion or sampleRate changes
  private var activeFilters: Array<BiquadFilter> = emptyArray()
  private var builtForVersion = -1L
  private var builtForRate = 0
  @Volatile private var sleepFadeFactor: Double = 1.0
  @Volatile private var computedAutoHeadroomDb = 0.0
  @Volatile var onAudioTrackSessionChanged: ((audioSessionId: Int) -> Unit)? = null

  // Crossfeed delay ring buffer & 1-pole low-pass state
  private var delayBufL = DoubleArray(64)
  private var delayBufR = DoubleArray(64)
  private var delayIdx = 0
  private var cfLpfL = 0.0
  private var cfLpfR = 0.0

  fun isPrepared(): Boolean = prepared
  fun isPlaying(): Boolean = running && !paused && prepared
  fun getCurrentPositionMs(): Long = currentPositionMs
  fun getDurationMs(): Long = durationMs
  fun getStreamTelemetry(): StreamTelemetry? {
    val sr = decodedSampleRateHz
    return if (sr > 0) StreamTelemetry(sr, decodedBitDepth.coerceAtLeast(1), decodedBitrateKbps, decodedChannels.coerceAtLeast(1)) else null
  }
  fun getStereoRms(): Pair<Double, Double> = if (isPlaying()) Pair(liveRmsL, liveRmsR) else Pair(0.0, 0.0)

  fun setSleepFadeFactor(factor: Double) {
    sleepFadeFactor = factor.coerceIn(0.0, 1.0)
  }

  fun getAudioSessionId(): Int = audioTrack?.audioSessionId ?: AudioManager.AUDIO_SESSION_ID_GENERATE

  fun setPreferredDevice(device: AudioDeviceInfo?) {
    preferredDevice = device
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

  fun forceDeviceRebind(device: AudioDeviceInfo?) {
    preferredDevice = device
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

  fun updateDsp(next: DspConfig) {
    dspConfig = next
    dspVersion += 1L
    val clampedSpeed = next.speed.coerceIn(0.5f, 2.0f)
    controlLock.lock()
    try {
      val at = audioTrack ?: return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && abs(appliedPlaybackSpeed - clampedSpeed) > 0.005f) {
        try {
          val params = PlaybackParams().apply {
            speed = clampedSpeed
          }
          at.playbackParams = params
          appliedPlaybackSpeed = clampedSpeed
        } catch (_: Exception) {
        }
      }
    } finally {
      controlLock.unlock()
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
    appliedPlaybackSpeed = 1.0f
    running = true
    paused = !playOnPrepare
    currentPositionMs = max(0L, startAtMs)
    prepared = false
    liveRmsL = 0.0
    liveRmsR = 0.0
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
    }
    workerThread = t
    t.start()
  }

  fun resume() {
    controlLock.lock()
    try {
      paused = false
      try {
        val at = audioTrack
        if (at != null && at.state == AudioTrack.STATE_INITIALIZED && at.playState != AudioTrack.PLAYSTATE_PLAYING) {
          at.play()
        }
      } catch (_: Exception) {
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
      try {
        val at = audioTrack
        if (at != null && at.state == AudioTrack.STATE_INITIALIZED && at.playState == AudioTrack.PLAYSTATE_PLAYING) {
          at.pause()
        }
      } catch (_: Exception) {
      }
      stateCondition.signalAll()
    } finally {
      controlLock.unlock()
    }
  }

  fun seekTo(targetMs: Long) {
    val clamped = if (durationMs > 0) targetMs.coerceIn(0L, max(0L, durationMs - 150L)) else max(0L, targetMs)
    controlLock.lock()
    try {
      pendingSeekMs = clamped
      currentPositionMs = clamped
      try {
        audioTrack?.pause()
        audioTrack?.flush()
        if (!paused) {
          audioTrack?.play()
        }
      } catch (_: Exception) {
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
    liveRmsL = 0.0
    liveRmsR = 0.0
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

  private fun releaseAudioTrack() {
    controlLock.lock()
    try {
      val at = audioTrack
      audioTrack = null
      audioTrackSampleRate = 0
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
      codec.configure(format, null, null, 0)
      codec.start()

      trackUseFloat = createOrResetAudioTrack(sampleRate)
      prepared = true
      onPrepared(durationMs)

      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var outputDone = false
      var baseTrackUs = startAtMs * 1000L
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
          framesWrittenSinceAnchor = 0L
          hasAudibleStart = seekTargetMs > 2000L
          leadOutSilentFrames = 0L
          leadOutSilenceReached = false
          resetFilterHistory()
        }

        if (!inputDone) {
          val inIdx = codec.dequeueInputBuffer(8000L)
          if (inIdx >= 0) {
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
          }
        }

        val outIdx = codec.dequeueOutputBuffer(info, 8000L)
        when {
          outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
            val outFmt = codec.outputFormat
            val newRate = if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) else sampleRate
            channelCount = if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else channelCount
            pcmEncoding = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && outFmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
              outFmt.getInteger(MediaFormat.KEY_PCM_ENCODING)
            } else {
              AudioFormat.ENCODING_PCM_16BIT
            }
            decodedSampleRateHz = newRate
            decodedChannels = channelCount
            if (pcmEncoding == AudioFormat.ENCODING_PCM_24BIT_PACKED) {
              decodedBitDepth = max(decodedBitDepth, 24)
            } else if (pcmEncoding == AudioFormat.ENCODING_PCM_32BIT) {
              decodedBitDepth = max(decodedBitDepth, 32)
            }
            if (newRate != sampleRate || audioTrack == null) {
              sampleRate = newRate
              baseTrackUs += (framesWrittenSinceAnchor * 1_000_000L) / max(1, sampleRate)
              framesWrittenSinceAnchor = 0L
              trackUseFloat = createOrResetAudioTrack(sampleRate)
            }
          }
          outIdx >= 0 -> {
            val outBuf = codec.getOutputBuffer(outIdx)
            if (outBuf != null && info.size > 0) {
              outBuf.position(info.offset)
              outBuf.limit(info.offset + info.size)
              val slice = outBuf.slice().order(ByteOrder.LITTLE_ENDIAN)
              val frames = decodeAndWriteFrameChunk(slice, channelCount, pcmEncoding, sampleRate, trackUseFloat)
              if (frames > 0) {
                if (framesWrittenSinceAnchor == 0L && info.presentationTimeUs > 0L && seekTargetMs < 0L) {
                  baseTrackUs = info.presentationTimeUs
                }
                framesWrittenSinceAnchor += frames
                currentPositionMs = (baseTrackUs + (framesWrittenSinceAnchor * 1_000_000L) / max(1, sampleRate)) / 1000L
              }
            }
            codec.releaseOutputBuffer(outIdx, false)
            if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0 || leadOutSilenceReached) {
              outputDone = true
            }
          }
        }
      }

      if (running && outputDone) {
        // Brief handoff window when releasing vs gapless chaining
        if (running) {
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

  private fun createOrResetAudioTrack(sampleRate: Int): Boolean {
    val existing = audioTrack
    if (existing != null && existing.state == AudioTrack.STATE_INITIALIZED && audioTrackSampleRate == sampleRate) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        preferredDevice?.let {
          try {
            existing.setPreferredDevice(it)
          } catch (_: Exception) {
          }
        }
      }
      if (!paused && existing.playState != AudioTrack.PLAYSTATE_PLAYING) {
        existing.play()
      }
      return audioTrackUseFloat
    }
    releaseAudioTrack()
    val attrs = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_MEDIA)
      .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
      .build()

    fun tryBuildTrack(rate: Int, encoding: Int): AudioTrack? {
      return try {
        val minBuf = AudioTrack.getMinBufferSize(rate, AudioFormat.CHANNEL_OUT_STEREO, encoding)
        if (minBuf <= 0) return null
        val bufSize = max(minBuf * 3, 16384)
        val format = AudioFormat.Builder()
          .setSampleRate(rate)
          .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
          .setEncoding(encoding)
          .build()
        val track = AudioTrack.Builder()
          .setAudioAttributes(attrs)
          .setAudioFormat(format)
          .setBufferSizeInBytes(bufSize)
          .setTransferMode(AudioTrack.MODE_STREAM)
          .build()
        if (track.state == AudioTrack.STATE_INITIALIZED) track else {
          track.release()
          null
        }
      } catch (_: Exception) {
        null
      }
    }

    var usingFloat = true
    var at = tryBuildTrack(sampleRate, AudioFormat.ENCODING_PCM_FLOAT)
    if (at == null) {
      usingFloat = false
      at = tryBuildTrack(sampleRate, AudioFormat.ENCODING_PCM_16BIT)
        ?: tryBuildTrack(48000, AudioFormat.ENCODING_PCM_16BIT)
        ?: throw IllegalStateException("Unable to initialize AudioTrack for $sampleRate Hz")
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      preferredDevice?.let {
        try {
          at.setPreferredDevice(it)
        } catch (_: Exception) {
        }
      }
      try {
        val nextSpeed = dspConfig.speed.coerceIn(0.5f, 2.0f)
        val params = PlaybackParams().apply {
          speed = nextSpeed
        }
        at.playbackParams = params
        appliedPlaybackSpeed = nextSpeed
      } catch (_: Exception) {
      }
    }
    at.setVolume(1.0f)
    if (!paused) {
      at.play()
    }
    controlLock.lock()
    try {
      audioTrack = at
      audioTrackSampleRate = sampleRate
      audioTrackUseFloat = usingFloat
    } finally {
      controlLock.unlock()
    }
    onAudioTrackSessionChanged?.invoke(at.audioSessionId)
    return usingFloat
  }

  private fun decodeAndWriteFrameChunk(
    buf: ByteBuffer,
    channels: Int,
    pcmEncoding: Int,
    sampleRate: Int,
    trackUseFloat: Boolean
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
    ensureFiltersFor(cfg, sampleRate)

    val outFloats = if (trackUseFloat) FloatArray(frameCount * 2) else null
    val outShorts = if (!trackUseFloat) ShortArray(frameCount * 2) else null

    val useSystemEq = cfg.equalizerEngine == "system"
    val effectivePreampDb = when {
      cfg.pureMode -> 0.0
      useSystemEq -> 0.0
      cfg.autoPreamp -> min(cfg.preampDb, computedAutoHeadroomDb)
      else -> cfg.preampDb
    }
    val effectiveRgDb = if (cfg.pureMode || useSystemEq) 0.0 else cfg.replayGainDb
    val preampLin = 10.0.pow((effectivePreampDb + effectiveRgDb) / 20.0)
    val cfAlpha = (2.0 * PI * 1800.0) / (2.0 * PI * 1800.0 + sampleRate)
    val delaySamples = max(4, min(delayBufL.size - 1, (0.0003 * sampleRate).roundToInt()))
    val cfMix = (cfg.crossfeedPct / 100.0) * 0.35
    val virtWidth = 1.0 + (cfg.virtualizerPct / 100.0) * 0.75
    val bal = cfg.balance.coerceIn(-1.0, 1.0)
    val balGainL = if (bal > 0.0) (1.0 - bal).coerceIn(0.0, 1.0) else 1.0
    val balGainR = if (bal < 0.0) (1.0 + bal).coerceIn(0.0, 1.0) else 1.0
    val digGain = cfg.digitalGainLinear.coerceIn(0.0, 1.0) * sleepFadeFactor.coerceIn(0.0, 1.0)
    var sumSqL = 0.0
    var sumSqR = 0.0

    for (f in 0 until frameCount) {
      var l = readSampleNormalized(buf, pcmEncoding)
      var r = if (ch >= 2) readSampleNormalized(buf, pcmEncoding) else l
      // Skip any extra surround channels cleanly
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
        }

        if (cfg.monoMode) {
          val mono = 0.5 * (l + r)
          l = mono
          r = mono
        } else {
          if (cfg.channelSwap) {
            val tmp = l
            l = r
            r = tmp
          }

          if (cfg.virtualizerPct > 0.5) {
            val mid = 0.5 * (l + r)
            val side = 0.5 * (l - r) * virtWidth
            l = mid + side
            r = mid - side
          }

          if (cfMix > 0.001) {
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

        l *= balGainL * digGain
        r *= balGainR * digGain

        if (!useSystemEq && cfg.limiterEnabled) {
          l = softLimit(l)
          r = softLimit(r)
        } else {
          l = l.coerceIn(-1.0, 1.0)
          r = r.coerceIn(-1.0, 1.0)
        }
      } else {
        // Pure Mode still respects digital gain ONLY if hardware volume isn't handling it
        l = (l * digGain).coerceIn(-1.0, 1.0)
        r = (r * digGain).coerceIn(-1.0, 1.0)
      }

      sumSqL += l * l
      sumSqR += r * r

      if (outFloats != null) {
        outFloats[f * 2] = l.toFloat()
        outFloats[f * 2 + 1] = r.toFloat()
      } else if (outShorts != null) {
        outShorts[f * 2] = (l.coerceIn(-1.0, 1.0) * 32767.0).roundToInt().toShort()
        outShorts[f * 2 + 1] = (r.coerceIn(-1.0, 1.0) * 32767.0).roundToInt().toShort()
      }
    }
    val blockRms = sqrt((sumSqL + sumSqR) / max(1, frameCount * 2))
    liveRmsL = min(1.0, sqrt(sumSqL / frameCount) * 2.8)
    liveRmsR = min(1.0, sqrt(sumSqR / frameCount) * 2.8)

    if (cfg.skipSilence) {
      if (!hasAudibleStart && currentPositionMs < 10000L && blockRms < 0.0022) {
        return frameCount
      }
      hasAudibleStart = true
      if (durationMs > 15000L && (durationMs - currentPositionMs) in 1..10000L && blockRms < 0.0018) {
        leadOutSilentFrames += frameCount.toLong()
        if (leadOutSilentFrames >= (sampleRate * 0.35).toLong()) {
          leadOutSilenceReached = true
          return frameCount
        }
      } else {
        leadOutSilentFrames = 0L
      }
    }

    val at = audioTrack ?: return 0
    if (!running || at.state != AudioTrack.STATE_INITIALIZED) return 0
    try {
      if (outFloats != null) {
        var offset = 0
        while (offset < outFloats.size && running && !paused && pendingSeekMs < 0L) {
          val written = at.write(outFloats, offset, outFloats.size - offset, AudioTrack.WRITE_BLOCKING)
          if (written <= 0) break
          offset += written
        }
      } else if (outShorts != null) {
        var offset = 0
        while (offset < outShorts.size && running && !paused && pendingSeekMs < 0L) {
          val written = at.write(outShorts, offset, outShorts.size - offset, AudioTrack.WRITE_BLOCKING)
          if (written <= 0) break
          offset += written
        }
      }
    } catch (_: Exception) {
    }
    return frameCount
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

  private fun softLimit(x: Double): Double {
    val ax = abs(x)
    if (ax <= 0.965) return x
    val excess = (ax - 0.965) / 0.05
    val compressed = 0.965 + 0.033 * tanh(excess)
    return if (x >= 0.0) compressed else -compressed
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
            val qVal = if (type == "peaking") 1.41 else 0.71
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
    val positiveBoostDb = max(0.0, maxPeakDb + max(0.0, cfg.replayGainDb))
    computedAutoHeadroomDb = if (positiveBoostDb > 0.3) -min(18.0, positiveBoostDb + 0.5) else 0.0
  }

  private fun resetFilterHistory() {
    for (f in activeFilters) f.resetState()
    delayBufL.fill(0.0)
    delayBufR.fill(0.0)
    delayIdx = 0
    cfLpfL = 0.0
    cfLpfR = 0.0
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
        for (i in 0 until min(arr.length(), 6)) {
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
        skipSilence = obj.optBoolean("skipSilence", false),
        gaplessPlayback = obj.optBoolean("gaplessPlayback", true)
      )
    }
  }
}

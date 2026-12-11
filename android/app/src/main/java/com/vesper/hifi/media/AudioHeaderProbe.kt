package com.vesper.hifi.media

import android.content.Context
import android.media.AudioFormat
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Fast lossless & compressed audio stream header prober for Android.
 * Extracts real per-track bit depth, sample rate (Hz), bitrate (kbps), and channels
 * from FLAC STREAMINFO, WAV fmt chunks, DSD (DSF/DSDIFF) headers, and MediaExtractor.
 */
object AudioHeaderProbe {
  data class StreamSpecs(
    val sampleRateHz: Int,
    val bitDepth: Int,
    val bitrateKbps: Int,
    val channels: Int
  )

  private const val PREF_NAME = "vesper_header_probe_v1"

  fun probeFileCached(
    context: Context,
    path: String,
    sizeBytes: Long,
    durationMs: Long
  ): StreamSpecs {
    val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
    val cacheKey = "$path|$sizeBytes|$durationMs"
    val cached = prefs.getString(cacheKey, null)
    if (cached != null) {
      val parts = cached.split("|")
      if (parts.size == 4) {
        val sr = parts[0].toIntOrNull()
        val bd = parts[1].toIntOrNull()
        val br = parts[2].toIntOrNull()
        val ch = parts[3].toIntOrNull()
        if (sr != null && sr > 0 && bd != null && br != null && ch != null) {
          return StreamSpecs(sr, bd, br, ch)
        }
      }
    }

    val probed = probeFileUncached(path, sizeBytes, durationMs)
    if (probed.sampleRateHz > 0) {
      prefs.edit()
        .putString(cacheKey, "${probed.sampleRateHz}|${probed.bitDepth}|${probed.bitrateKbps}|${probed.channels}")
        .apply()
    }
    return probed
  }

  fun probeUri(context: Context, uri: Uri, durationMs: Long): StreamSpecs? {
    val sizeBytes = try {
      context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
        afd.length
      } ?: 0L
    } catch (_: Exception) {
      0L
    }

    try {
      context.contentResolver.openInputStream(uri)?.use { stream ->
        val header = ByteArray(1024)
        val read = readFullyAtMost(stream, header)
        if (read > 0) {
          val parsed = parseHeaderBytes(header, read, uri.lastPathSegment ?: "", sizeBytes, durationMs)
          if (parsed != null) return parsed
        }
      }
    } catch (_: Exception) {
    }

    return probeViaMediaExtractor(null, context, uri, sizeBytes, durationMs)
  }

  private fun probeFileUncached(path: String, sizeBytes: Long, durationMs: Long): StreamSpecs {
    val file = File(path)
    val actualSize = if (sizeBytes > 0L) sizeBytes else file.length()

    try {
      FileInputStream(file).use { fis ->
        val header = ByteArray(1024)
        val read = readFullyAtMost(fis, header)
        if (read > 0) {
          val parsed = parseHeaderBytes(header, read, path, actualSize, durationMs)
          if (parsed != null) return parsed
        }
      }
    } catch (_: Exception) {
    }

    val extracted = probeViaMediaExtractor(path, null, null, actualSize, durationMs)
    if (extracted != null) return extracted

    val estBitrate = computeBitrateKbps(actualSize, durationMs, 1411)
    return StreamSpecs(
      sampleRateHz = 44100,
      bitDepth = if (path.endsWith(".dsf", true) || path.endsWith(".dff", true)) 1 else 16,
      bitrateKbps = estBitrate,
      channels = 2
    )
  }

  private fun parseHeaderBytes(
    bytes: ByteArray,
    len: Int,
    nameOrPath: String,
    sizeBytes: Long,
    durationMs: Long
  ): StreamSpecs? {
    // 1. FLAC: "fLaC" + metadata block header + STREAMINFO (34 bytes)
    if (len >= 42 && bytes[0] == 'f'.code.toByte() && bytes[1] == 'L'.code.toByte() &&
      bytes[2] == 'a'.code.toByte() && bytes[3] == 'C'.code.toByte()
    ) {
      val blockType = bytes[4].toInt() and 0x7F
      if (blockType == 0) {
        val sr = ((bytes[18].toInt() and 0xFF) shl 12) or
          ((bytes[19].toInt() and 0xFF) shl 4) or
          ((bytes[20].toInt() and 0xF0) ushr 4)
        val channels = ((bytes[20].toInt() and 0x0E) ushr 1) + 1
        val bps = (((bytes[20].toInt() and 0x01) shl 4) or ((bytes[21].toInt() and 0xF0) ushr 4)) + 1

        val totalSamplesHi = (bytes[21].toLong() and 0x0FL) shl 32
        val totalSamplesLo = ((bytes[22].toLong() and 0xFFL) shl 24) or
          ((bytes[23].toLong() and 0xFFL) shl 16) or
          ((bytes[24].toLong() and 0xFFL) shl 8) or
          (bytes[25].toLong() and 0xFFL)
        val totalSamples = totalSamplesHi or totalSamplesLo

        val accurateDurMs = if (sr > 0 && totalSamples > 0L) {
          (totalSamples * 1000L) / sr
        } else {
          durationMs
        }
        val normalizedDepth = normalizeBitDepth(bps)
        if (sr in 8000..768000) {
          return StreamSpecs(
            sampleRateHz = sr,
            bitDepth = normalizedDepth,
            bitrateKbps = computeBitrateKbps(sizeBytes, accurateDurMs, 1000),
            channels = channels.coerceIn(1, 8)
          )
        }
      }
    }

    // 2. WAV: "RIFF"...."WAVE" -> walk chunks for "fmt "
    if (len >= 44 && bytes[0] == 'R'.code.toByte() && bytes[1] == 'I'.code.toByte() &&
      bytes[2] == 'F'.code.toByte() && bytes[3] == 'F'.code.toByte() &&
      bytes[8] == 'W'.code.toByte() && bytes[9] == 'A'.code.toByte() &&
      bytes[10] == 'V'.code.toByte() && bytes[11] == 'E'.code.toByte()
    ) {
      var pos = 12
      while (pos + 8 <= len) {
        val chunkId = String(bytes, pos, 4, Charsets.US_ASCII)
        val chunkSize = le32(bytes, pos + 4)
        if (chunkId == "fmt " && pos + 24 <= len) {
          val channels = le16(bytes, pos + 10).coerceIn(1, 8)
          val sr = le32(bytes, pos + 12)
          val byteRate = le32(bytes, pos + 16)
          val bps = le16(bytes, pos + 22)
          if (sr in 8000..768000) {
            val kbps = if (byteRate > 0) (byteRate * 8) / 1000 else computeBitrateKbps(sizeBytes, durationMs, 1411)
            return StreamSpecs(
              sampleRateHz = sr,
              bitDepth = normalizeBitDepth(bps),
              bitrateKbps = kbps,
              channels = channels
            )
          }
        }
        if (chunkSize <= 0) break
        pos += 8 + chunkSize + (chunkSize and 1)
      }
    }

    // 3. DSF: "DSD " header -> "fmt " chunk at offset 28
    if (len >= 80 && bytes[0] == 'D'.code.toByte() && bytes[1] == 'S'.code.toByte() &&
      bytes[2] == 'D'.code.toByte() && bytes[3] == ' '.code.toByte() &&
      bytes[28] == 'f'.code.toByte() && bytes[29] == 'm'.code.toByte() &&
      bytes[30] == 't'.code.toByte() && bytes[31] == ' '.code.toByte()
    ) {
      val channels = le32(bytes, 52).coerceIn(1, 6)
      val sr = le32(bytes, 56)
      if (sr > 0) {
        return StreamSpecs(
          sampleRateHz = sr,
          bitDepth = 1,
          bitrateKbps = max(2822, (sr * channels) / 1000),
          channels = channels
        )
      }
    }

    // 4. ID3v2 prefix on FLAC/MP3/DSF? Check if MP3 frame sync or skip ID3 size for FLAC inside ID3
    if (len >= 10 && bytes[0] == 'I'.code.toByte() && bytes[1] == 'D'.code.toByte() && bytes[2] == '3'.code.toByte()) {
      // Leave compressed/ID3 streams to MediaExtractor below
      if (nameOrPath.endsWith(".dsf", true) || nameOrPath.endsWith(".dff", true)) {
        return StreamSpecs(2822400, 1, 5645, 2)
      }
    }

    return null
  }

  private fun probeViaMediaExtractor(
    path: String?,
    context: Context?,
    uri: Uri?,
    sizeBytes: Long,
    durationMs: Long
  ): StreamSpecs? {
    val extractor = MediaExtractor()
    return try {
      when {
        path != null -> extractor.setDataSource(path)
        context != null && uri != null -> extractor.setDataSource(context, uri, null)
        else -> return null
      }
      for (i in 0 until extractor.trackCount) {
        val fmt = extractor.getTrackFormat(i)
        val mime = fmt.getString(MediaFormat.KEY_MIME) ?: continue
        if (!mime.startsWith("audio/")) continue

        val sr = if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
        val ch = if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 2
        val fmtDurMs = if (fmt.containsKey(MediaFormat.KEY_DURATION)) fmt.getLong(MediaFormat.KEY_DURATION) / 1000L else durationMs

        val pcmDepth = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && fmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
          when (fmt.getInteger(MediaFormat.KEY_PCM_ENCODING)) {
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> 24
            AudioFormat.ENCODING_PCM_32BIT, AudioFormat.ENCODING_PCM_FLOAT -> 32
            else -> 16
          }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && fmt.containsKey("bits-per-sample")) {
          normalizeBitDepth(fmt.getInteger("bits-per-sample"))
        } else if (mime.contains("alac", true) || mime.contains("flac", true)) {
          val est = computeBitrateKbps(sizeBytes, fmtDurMs, 900)
          if (est > 1550 || sr > 48000) 24 else 16
        } else {
          16
        }

        val kbps = if (fmt.containsKey(MediaFormat.KEY_BIT_RATE)) {
          (fmt.getInteger(MediaFormat.KEY_BIT_RATE) / 1000).coerceAtLeast(32)
        } else {
          computeBitrateKbps(sizeBytes, fmtDurMs, 320)
        }

        return StreamSpecs(
          sampleRateHz = sr.coerceAtLeast(8000),
          bitDepth = pcmDepth,
          bitrateKbps = kbps,
          channels = ch.coerceIn(1, 8)
        )
      }
      null
    } catch (_: Exception) {
      null
    } finally {
      try {
        extractor.release()
      } catch (_: Exception) {
      }
    }
  }

  private fun computeBitrateKbps(sizeBytes: Long, durationMs: Long, fallback: Int): Int {
    if (sizeBytes <= 0L || durationMs <= 200L) return fallback
    val durSec = durationMs / 1000.0
    return ((sizeBytes * 8.0) / durSec / 1000.0).roundToInt().coerceIn(32, 24576)
  }

  private fun normalizeBitDepth(raw: Int): Int {
    return when {
      raw >= 32 -> 32
      raw >= 24 -> 24
      raw == 1 -> 1
      else -> 16
    }
  }

  private fun le16(b: ByteArray, off: Int): Int {
    return (b[off].toInt() and 0xFF) or ((b[off + 1].toInt() and 0xFF) shl 8)
  }

  private fun le32(b: ByteArray, off: Int): Int {
    return (b[off].toInt() and 0xFF) or
      ((b[off + 1].toInt() and 0xFF) shl 8) or
      ((b[off + 2].toInt() and 0xFF) shl 16) or
      ((b[off + 3].toInt() and 0xFF) shl 24)
  }

  private fun readFullyAtMost(stream: InputStream, target: ByteArray): Int {
    var total = 0
    while (total < target.size) {
      val r = stream.read(target, total, target.size - total)
      if (r <= 0) break
      total += r
    }
    return total
  }
}

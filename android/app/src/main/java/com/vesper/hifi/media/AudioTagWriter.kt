package com.vesper.hifi.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/**
 * Lossless streaming audio metadata writer for Android MediaStore files.
 * Modifies metadata containers only (FLAC Vorbis/Picture, MP3 ID3v2.3, MP4/M4A ilst + stco/co64)
 * while stream-copying raw audio frames bit-for-bit without re-encoding.
 */
object AudioTagWriter {

  data class TagWriteRequest(
    val title: String? = null,
    val artist: String? = null,
    val album: String? = null,
    val genre: String? = null,
    val year: Int? = null,
    val lyrics: String? = null,
    val artBase64: String? = null,
    val artMime: String? = null,
    val artUrl: String? = null
  )

  fun parseRequest(jsonStr: String): TagWriteRequest {
    val obj = JSONObject(jsonStr)
    fun optNullableStr(key: String): String? {
      if (!obj.has(key) || obj.isNull(key)) return null
      return obj.optString(key)
    }
    val yr = if (obj.has("year") && !obj.isNull("year")) obj.optInt("year", 0).takeIf { it > 1900 } else null
    return TagWriteRequest(
      title = optNullableStr("title"),
      artist = optNullableStr("artist"),
      album = optNullableStr("album"),
      genre = optNullableStr("genre"),
      year = yr,
      lyrics = optNullableStr("lyrics"),
      artBase64 = optNullableStr("artBase64"),
      artMime = optNullableStr("artMime"),
      artUrl = optNullableStr("artUrl")
    )
  }

  /**
   * Resolves image bytes from Base64 or HTTPS URL, normalizing WebP/exotic images into clean JPEG/PNG
   * so Android MediaStore, FLAC players, ID3v2 parsers, and desktop players display the cover reliably.
   */
  fun resolveArtworkBytes(req: TagWriteRequest): Pair<ByteArray, String>? {
    val rawAndMime: Pair<ByteArray, String>? = when {
      !req.artBase64.isNullOrBlank() -> {
        val clean = req.artBase64.substringAfter("base64,", req.artBase64).trim()
        val decoded = Base64.decode(clean, Base64.DEFAULT)
        if (decoded.isEmpty()) null else Pair(decoded, req.artMime?.ifBlank { "image/jpeg" } ?: "image/jpeg")
      }
      !req.artUrl.isNullOrBlank() && req.artUrl.startsWith("https://", ignoreCase = true) -> {
        downloadHttpsImage(req.artUrl)
      }
      else -> null
    }

    val (bytes, hintMime) = rawAndMime ?: return null
    val isPng = bytes.size >= 8 &&
      bytes[0] == 0x89.toByte() && bytes[1] == 0x50.toByte() && bytes[2] == 0x4E.toByte() && bytes[3] == 0x47.toByte()
    val isJpeg = bytes.size >= 3 &&
      bytes[0] == 0xFF.toByte() && bytes[1] == 0xD8.toByte() && bytes[2] == 0xFF.toByte()

    if ((isPng || isJpeg) && bytes.size <= 6 * 1024 * 1024) {
      return Pair(bytes, if (isPng) "image/png" else "image/jpeg")
    }

    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return if (isPng || isJpeg) Pair(bytes, hintMime) else null
    return try {
      val scaled = if (bmp.width > 1200 || bmp.height > 1200) {
        val scale = 1200.0 / maxOf(bmp.width, bmp.height).toDouble()
        Bitmap.createScaledBitmap(bmp, (bmp.width * scale).toInt().coerceAtLeast(1), (bmp.height * scale).toInt().coerceAtLeast(1), true)
      } else {
        bmp
      }
      val baos = ByteArrayOutputStream()
      scaled.compress(Bitmap.CompressFormat.JPEG, 92, baos)
      if (scaled !== bmp && !scaled.isRecycled) scaled.recycle()
      Pair(baos.toByteArray(), "image/jpeg")
    } finally {
      if (!bmp.isRecycled) bmp.recycle()
    }
  }

  private fun downloadHttpsImage(rawUrl: String): Pair<ByteArray, String>? {
    var currentUrl = rawUrl.trim()
    var redirects = 0
    while (redirects < 6) {
      var conn: HttpURLConnection? = null
      try {
        val url = URL(currentUrl)
        if (!url.protocol.equals("https", ignoreCase = true)) return null
        conn = (url.openConnection() as HttpURLConnection).apply {
          instanceFollowRedirects = false
          connectTimeout = 9000
          readTimeout = 12000
          requestMethod = "GET"
          setRequestProperty("User-Agent", "VersporHiFi/2.0 (Android; cover-embed)")
          setRequestProperty("Accept", "image/*,*/*")
        }
        val code = conn.responseCode
        if (code in 300..399) {
          val loc = conn.getHeaderField("Location")
          conn.disconnect()
          if (loc.isNullOrBlank() || !loc.startsWith("https://", ignoreCase = true)) return null
          currentUrl = loc
          redirects++
          continue
        }
        if (code !in 200..299) return null
        val mime = conn.contentType?.substringBefore(';')?.trim()?.lowercase() ?: "image/jpeg"
        val out = ByteArrayOutputStream()
        conn.inputStream.use { input ->
          val buf = ByteArray(16384)
          var total = 0
          while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            total += n
            if (total > 12 * 1024 * 1024) return null
            out.write(buf, 0, n)
          }
        }
        val data = out.toByteArray()
        return if (data.isEmpty()) null else Pair(data, mime)
      } catch (_: Exception) {
        return null
      } finally {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
        }
      }
    }
    return null
  }

  /**
   * Reads source MediaStore URI and writes a losslessly re-tagged copy into [outTempFile].
   */
  fun writeTaggedCopy(
    context: Context,
    mediaUri: Uri,
    outTempFile: File,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ): String {
    val fileName = queryDisplayName(context, mediaUri) ?: mediaUri.lastPathSegment.orEmpty()
    val head = ByteArray(16)
    val headLen = context.contentResolver.openInputStream(mediaUri)?.use { it.read(head) } ?: 0
    if (headLen <= 0) {
      throw IllegalStateException("Cannot read audio file stream.")
    }

    val format = detectFormat(head, headLen, fileName)
      ?: throw IllegalArgumentException("Unsupported file format for permanent embedding ($fileName). Supported: FLAC, MP3, M4A/ALAC.")

    when (format) {
      "flac" -> writeFlacCopy(context, mediaUri, outTempFile, req, resolvedArt)
      "mp3" -> writeMp3Copy(context, mediaUri, outTempFile, req, resolvedArt)
      "m4a" -> writeMp4Copy(context, mediaUri, outTempFile, req, resolvedArt)
    }
    return format
  }

  /**
   * Extracts embedded cover bytes directly from FLAC / MP3 / MP4 so app artwork refreshes instantly
   * without waiting for Android MediaStore thumbnail cache invalidation.
   */
  fun extractEmbeddedCover(context: Context, mediaUri: Uri): Pair<ByteArray, String>? {
    return try {
      context.contentResolver.openInputStream(mediaUri)?.use { input ->
        val magic = ByteArray(10)
        val read = readFullyOrEof(input, magic, 0, 10)
        if (read < 4) return null
        if (magic[0] == 0x66.toByte() && magic[1] == 0x4C.toByte() && magic[2] == 0x61.toByte() && magic[3] == 0x43.toByte()) {
          val pref = magic.copyOfRange(4, read)
          val seq = java.io.SequenceInputStream(java.io.ByteArrayInputStream(pref), input)
          val hdr = ByteArray(4)
          while (readFullyOrEof(seq, hdr, 0, 4) == 4) {
            val isLast = (hdr[0].toInt() and 0x80) != 0
            val blockType = hdr[0].toInt() and 0x7F
            val size = readU24BE(hdr, 1)
            if (size < 0 || size > 16 * 1024 * 1024) break
            if (blockType == 6) {
              val blk = ByteArray(size)
              if (readFullyOrEof(seq, blk, 0, size) != size) break
              var p = 4
              if (p + 4 > blk.size) break
              val mimeLen = readU32BE(blk, p); p += 4
              if (p + mimeLen + 4 > blk.size) break
              val mime = String(blk, p, mimeLen, StandardCharsets.UTF_8).ifBlank { "image/jpeg" }
              p += mimeLen
              val descLen = readU32BE(blk, p); p += 4 + descLen + 16
              if (p + 4 > blk.size) break
              val dataLen = readU32BE(blk, p); p += 4
              if (dataLen > 0 && p + dataLen <= blk.size) {
                return Pair(blk.copyOfRange(p, p + dataLen), mime)
              }
            } else {
              skipExact(seq, size.toLong())
            }
            if (isLast) break
          }
          null
        } else if (magic[0] == 0x49.toByte() && magic[1] == 0x44.toByte() && magic[2] == 0x33.toByte() && read == 10) {
          extractMp3Cover(magic, input)
        } else {
          null
        }
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun extractMp3Cover(header10: ByteArray, bodyInput: InputStream): Pair<ByteArray, String>? {
    val versionMajor = header10[3].toInt() and 0xFF
    val flags = header10[5].toInt() and 0xFF
    val tagSize = readSyncSafe32(header10, 6).coerceAtMost(24 * 1024 * 1024)
    if (tagSize <= 10 || (versionMajor != 3 && versionMajor != 4)) return null
    val tagBytes = ByteArray(tagSize)
    val got = readFullyOrEof(bodyInput, tagBytes, 0, tagSize)
    if (got <= 10) return null
    var pos = 0
    if ((flags and 0x40) != 0 && pos + 4 <= got) {
      val extSize = if (versionMajor == 4) readSyncSafe32(tagBytes, pos) else readU32BE(tagBytes, pos) + 4
      pos += maxOf(4, extSize)
    }
    while (pos + 10 <= got) {
      if (tagBytes[pos] == 0.toByte()) break
      val frameId = String(tagBytes, pos, 4, StandardCharsets.ISO_8859_1)
      val frameSize = if (versionMajor == 4) readSyncSafe32(tagBytes, pos + 4) else readU32BE(tagBytes, pos + 4)
      pos += 10
      if (frameSize <= 0 || pos + frameSize > got) break
      if (frameId == "APIC" && frameSize > 5) {
        val frame = tagBytes.copyOfRange(pos, pos + frameSize)
        val enc = frame[0].toInt() and 0xFF
        val mimeEnd = indexOfByte(frame, 0, 1)
        if (mimeEnd > 1 && mimeEnd + 2 < frame.size) {
          val mime = String(frame, 1, mimeEnd - 1, StandardCharsets.ISO_8859_1).ifBlank { "image/jpeg" }
          val descStart = mimeEnd + 2
          val descEnd = findNullTerm(frame, descStart, enc)
          val imgStart = (descEnd + if (enc == 1 || enc == 2) 2 else 1).coerceAtMost(frame.size)
          if (imgStart < frame.size) {
            return Pair(frame.copyOfRange(imgStart, frame.size), mime)
          }
        }
      }
      pos += frameSize
    }
    return null
  }

  private fun detectFormat(head: ByteArray, len: Int, fileName: String): String? {
    if (len >= 4 && head[0] == 0x66.toByte() && head[1] == 0x4C.toByte() && head[2] == 0x61.toByte() && head[3] == 0x43.toByte()) {
      return "flac"
    }
    if (len >= 3 && head[0] == 0x49.toByte() && head[1] == 0x44.toByte() && head[2] == 0x33.toByte()) {
      return "mp3"
    }
    if (len >= 8 && head[4] == 0x66.toByte() && head[5] == 0x74.toByte() && head[6] == 0x79.toByte() && head[7] == 0x70.toByte()) {
      return "m4a"
    }
    val ext = fileName.substringAfterLast('.', "").lowercase()
    return when {
      ext == "flac" -> "flac"
      ext == "mp3" -> "mp3"
      ext in listOf("m4a", "mp4", "alac", "aac") -> "m4a"
      len >= 2 && (head[0].toInt() and 0xFF) == 0xFF && (head[1].toInt() and 0xE0) == 0xE0 -> "mp3"
      else -> null
    }
  }

  private fun writeFlacCopy(
    context: Context,
    mediaUri: Uri,
    outTempFile: File,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ) {
    context.contentResolver.openInputStream(mediaUri)?.use { rawIn ->
      val inStream = rawIn.buffered(65536)
      val magic = ByteArray(4)
      if (readFullyOrEof(inStream, magic, 0, 4) != 4 ||
        magic[0] != 0x66.toByte() || magic[1] != 0x4C.toByte() || magic[2] != 0x61.toByte() || magic[3] != 0x43.toByte()
      ) {
        throw IllegalStateException("Invalid FLAC header")
      }

      var streamInfoBlock: ByteArray? = null
      var existingVorbisBlock: ByteArray? = null
      val preservedBlocks = ArrayList<Pair<Int, ByteArray>>()
      val existingPictures = ArrayList<ByteArray>()
      val hdr = ByteArray(4)

      while (true) {
        if (readFullyOrEof(inStream, hdr, 0, 4) != 4) {
          throw IllegalStateException("Truncated FLAC metadata header")
        }
        val isLast = (hdr[0].toInt() and 0x80) != 0
        val blockType = hdr[0].toInt() and 0x7F
        val blockSize = readU24BE(hdr, 1)
        if (blockSize < 0 || blockSize > 0xFFFFFF) {
          throw IllegalStateException("Invalid FLAC metadata block size")
        }
        val data = ByteArray(blockSize)
        if (readFullyOrEof(inStream, data, 0, blockSize) != blockSize) {
          throw IllegalStateException("Truncated FLAC metadata block")
        }
        when (blockType) {
          0 -> if (streamInfoBlock == null) streamInfoBlock = data
          4 -> if (existingVorbisBlock == null) existingVorbisBlock = data
          6 -> existingPictures.add(data)
          1 -> {} // Drop old PADDING; emit clean padding below
          else -> preservedBlocks.add(Pair(blockType, data))
        }
        if (isLast) break
      }

      val streamInfo = streamInfoBlock ?: throw IllegalStateException("Missing FLAC STREAMINFO")
      val vorbisBlock = rebuildVorbisComment(existingVorbisBlock, req)

      val outBlocks = ArrayList<Pair<Int, ByteArray>>()
      outBlocks.add(Pair(0, streamInfo))
      outBlocks.addAll(preservedBlocks)
      outBlocks.add(Pair(4, vorbisBlock))

      if (resolvedArt != null) {
        val picBlock = buildFlacPictureBlock(resolvedArt.first, resolvedArt.second)
        if (picBlock.size > 0xFFFFFF) {
          throw IllegalArgumentException("Artwork exceeds 16 MB FLAC block limit.")
        }
        outBlocks.add(Pair(6, picBlock))
        for (oldPic in existingPictures) {
          val picType = if (oldPic.size >= 4) readU32BE(oldPic, 0) else 0
          if (picType != 3) outBlocks.add(Pair(6, oldPic))
        }
      } else {
        for (oldPic in existingPictures) {
          outBlocks.add(Pair(6, oldPic))
        }
      }
      outBlocks.add(Pair(1, ByteArray(1024))) // Clean PADDING block

      FileOutputStream(outTempFile).buffered(65536).use { out ->
        out.write(byteArrayOf(0x66, 0x4C, 0x61, 0x43))
        for (i in outBlocks.indices) {
          val (type, data) = outBlocks[i]
          val lastBit = if (i == outBlocks.lastIndex) 0x80 else 0
          out.write(lastBit or (type and 0x7F))
          out.write((data.size ushr 16) and 0xFF)
          out.write((data.size ushr 8) and 0xFF)
          out.write(data.size and 0xFF)
          out.write(data)
        }
        copyStream(inStream, out)
        out.flush()
      }
    } ?: throw IllegalStateException("Failed to open input stream for FLAC write")
  }

  private fun rebuildVorbisComment(existing: ByteArray?, req: TagWriteRequest): ByteArray {
    var vendor = "Verspor Hi-Fi"
    val keptComments = ArrayList<String>()

    val replaceKeys = HashSet<String>()
    if (!req.title.isNullOrBlank()) replaceKeys.add("TITLE")
    if (!req.artist.isNullOrBlank()) replaceKeys.add("ARTIST")
    if (!req.album.isNullOrBlank()) replaceKeys.add("ALBUM")
    if (!req.genre.isNullOrBlank()) replaceKeys.add("GENRE")
    if (req.year != null && req.year > 1900) {
      replaceKeys.add("DATE")
      replaceKeys.add("YEAR")
    }
    if (req.lyrics != null) {
      replaceKeys.add("LYRICS")
      replaceKeys.add("SYNCEDLYRICS")
      replaceKeys.add("UNSYNCEDLYRICS")
      replaceKeys.add("UNSYNCED LYRICS")
    }

    if (existing != null && existing.size >= 8) {
      var p = 0
      val vendorLen = readU32LE(existing, p); p += 4
      if (vendorLen >= 0 && p + vendorLen + 4 <= existing.size) {
        vendor = String(existing, p, vendorLen, StandardCharsets.UTF_8).ifBlank { vendor }
        p += vendorLen
        val count = readU32LE(existing, p); p += 4
        var idx = 0
        while (idx < count && p + 4 <= existing.size) {
          val len = readU32LE(existing, p); p += 4
          if (len < 0 || p + len > existing.size) break
          val raw = String(existing, p, len, StandardCharsets.UTF_8)
          p += len
          idx++
          val eq = raw.indexOf('=')
          if (eq > 0) {
            val keyUpper = raw.substring(0, eq).uppercase().trim()
            if (!replaceKeys.contains(keyUpper)) {
              keptComments.add(raw)
            }
          }
        }
      }
    }

    if (!req.title.isNullOrBlank()) keptComments.add("TITLE=${req.title.trim()}")
    if (!req.artist.isNullOrBlank()) keptComments.add("ARTIST=${req.artist.trim()}")
    if (!req.album.isNullOrBlank()) keptComments.add("ALBUM=${req.album.trim()}")
    if (!req.genre.isNullOrBlank()) keptComments.add("GENRE=${req.genre.trim()}")
    if (req.year != null && req.year > 1900 && req.year < 2100) keptComments.add("DATE=${req.year}")
    if (!req.lyrics.isNullOrBlank()) {
      val cleanLyrics = req.lyrics.replace("\r\n", "\n").trim()
      keptComments.add("LYRICS=$cleanLyrics")
      keptComments.add("UNSYNCEDLYRICS=$cleanLyrics")
    }

    val baos = ByteArrayOutputStream()
    val vendorBytes = vendor.toByteArray(StandardCharsets.UTF_8)
    writeU32LEStream(baos, vendorBytes.size)
    baos.write(vendorBytes)
    writeU32LEStream(baos, keptComments.size)
    for (entry in keptComments) {
      val cBytes = entry.toByteArray(StandardCharsets.UTF_8)
      writeU32LEStream(baos, cBytes.size)
      baos.write(cBytes)
    }
    return baos.toByteArray()
  }

  private fun buildFlacPictureBlock(imageBytes: ByteArray, mimeRaw: String): ByteArray {
    val mime = if (mimeRaw == "image/png" || mimeRaw == "image/jpeg") mimeRaw else "image/jpeg"
    val mimeBytes = mime.toByteArray(StandardCharsets.US_ASCII)
    val descBytes = "Front Cover".toByteArray(StandardCharsets.US_ASCII)
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.size, opts)
    val w = opts.outWidth.coerceAtLeast(0)
    val h = opts.outHeight.coerceAtLeast(0)

    val baos = ByteArrayOutputStream(32 + mimeBytes.size + descBytes.size + imageBytes.size)
    writeU32BEStream(baos, 3) // Front Cover
    writeU32BEStream(baos, mimeBytes.size)
    baos.write(mimeBytes)
    writeU32BEStream(baos, descBytes.size)
    baos.write(descBytes)
    writeU32BEStream(baos, w)
    writeU32BEStream(baos, h)
    writeU32BEStream(baos, 24)
    writeU32BEStream(baos, 0)
    writeU32BEStream(baos, imageBytes.size)
    baos.write(imageBytes)
    return baos.toByteArray()
  }

  private fun writeMp3Copy(
    context: Context,
    mediaUri: Uri,
    outTempFile: File,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ) {
    context.contentResolver.openInputStream(mediaUri)?.use { rawIn ->
      val inStream = rawIn.buffered(65536)
      val head = ByteArray(10)
      val headRead = readFullyOrEof(inStream, head, 0, 10)
      val hasId3 = headRead == 10 &&
        head[0] == 0x49.toByte() && head[1] == 0x44.toByte() && head[2] == 0x33.toByte()

      val preservedFrames = ArrayList<ByteArray>()
      var leftoverPrefix: ByteArray? = null

      val replaceIds = HashSet<String>()
      if (!req.title.isNullOrBlank()) replaceIds.add("TIT2")
      if (!req.artist.isNullOrBlank()) replaceIds.add("TPE1")
      if (!req.album.isNullOrBlank()) replaceIds.add("TALB")
      if (!req.genre.isNullOrBlank()) replaceIds.add("TCON")
      if (req.year != null && req.year > 1900) {
        replaceIds.add("TYER")
        replaceIds.add("TDRC")
      }
      if (req.lyrics != null) {
        replaceIds.add("USLT")
        replaceIds.add("SYLT")
      }

      if (hasId3) {
        val versionMajor = head[3].toInt() and 0xFF
        val flags = head[5].toInt() and 0xFF
        val tagSize = readSyncSafe32(head, 6).coerceAtMost(32 * 1024 * 1024)
        val hasFooter = (flags and 0x10) != 0
        val tagBytes = ByteArray(tagSize)
        val got = readFullyOrEof(inStream, tagBytes, 0, tagSize)
        if (hasFooter) skipExact(inStream, 10L)

        var pos = 0
        if ((flags and 0x40) != 0 && pos + 4 <= got) {
          val extSize = if (versionMajor == 4) readSyncSafe32(tagBytes, pos) else readU32BE(tagBytes, pos) + 4
          pos += maxOf(4, extSize)
        }
        if (versionMajor == 3 || versionMajor == 4) {
          while (pos + 10 <= got) {
            if (tagBytes[pos] == 0.toByte()) break
            val frameId = String(tagBytes, pos, 4, StandardCharsets.ISO_8859_1)
            if (!frameId.all { it in 'A'..'Z' || it in '0'..'9' }) break
            val frameSize = if (versionMajor == 4) readSyncSafe32(tagBytes, pos + 4) else readU32BE(tagBytes, pos + 4)
            val frameFlags = ((tagBytes[pos + 8].toInt() and 0xFF) shl 8) or (tagBytes[pos + 9].toInt() and 0xFF)
            pos += 10
            if (frameSize <= 0 || pos + frameSize > got) break
            val body = tagBytes.copyOfRange(pos, pos + frameSize)
            pos += frameSize
            if (replaceIds.contains(frameId)) continue
            if (frameId == "APIC" && resolvedArt != null) {
              val mimeEnd = indexOfByte(body, 0, 1)
              val picType = if (mimeEnd > 0 && mimeEnd + 1 < body.size) body[mimeEnd + 1].toInt() and 0xFF else 3
              if (picType == 3) continue
            }
            if (frameId == "TXXX" && req.lyrics != null && body.size > 2) {
              val sample = String(body, 0, minOf(body.size, 48), StandardCharsets.ISO_8859_1)
                .replace("\u0000", "").uppercase()
              if (sample.contains("LYRICS")) continue
            }
            if ((frameFlags and 0x0F) != 0) continue
            preservedFrames.add(buildId3v23Frame(frameId, body))
          }
        }
      } else if (headRead > 0) {
        leftoverPrefix = head.copyOf(headRead)
      }

      if (!req.title.isNullOrBlank()) preservedFrames.add(buildId3TextFrame("TIT2", req.title.trim()))
      if (!req.artist.isNullOrBlank()) preservedFrames.add(buildId3TextFrame("TPE1", req.artist.trim()))
      if (!req.album.isNullOrBlank()) preservedFrames.add(buildId3TextFrame("TALB", req.album.trim()))
      if (!req.genre.isNullOrBlank()) preservedFrames.add(buildId3TextFrame("TCON", req.genre.trim()))
      if (req.year != null && req.year > 1900 && req.year < 2100) {
        preservedFrames.add(buildId3TextFrame("TYER", req.year.toString()))
      }
      if (!req.lyrics.isNullOrBlank()) {
        val clean = req.lyrics.replace("\r\n", "\n").trim()
        preservedFrames.add(buildId3UsltFrame(clean))
        preservedFrames.add(buildId3TxxxLyricsFrame(clean))
      }
      if (resolvedArt != null) {
        preservedFrames.add(buildId3ApicFrame(resolvedArt.first, resolvedArt.second))
      }

      val padding = ByteArray(512)
      var payloadSize = padding.size
      for (f in preservedFrames) payloadSize += f.size

      FileOutputStream(outTempFile).buffered(65536).use { out ->
        val header = ByteArray(10)
        header[0] = 0x49
        header[1] = 0x44
        header[2] = 0x33
        header[3] = 0x03
        header[4] = 0x00
        header[5] = 0x00
        writeSyncSafe32(header, 6, payloadSize)
        out.write(header)
        for (f in preservedFrames) out.write(f)
        out.write(padding)
        if (leftoverPrefix != null) out.write(leftoverPrefix)
        copyStream(inStream, out)
        out.flush()
      }
    } ?: throw IllegalStateException("Failed to open input stream for MP3 write")
  }

  private fun buildId3v23Frame(frameId: String, body: ByteArray): ByteArray {
    val out = ByteArray(10 + body.size)
    for (i in 0 until 4) out[i] = frameId[i].code.toByte()
    out[4] = ((body.size ushr 24) and 0xFF).toByte()
    out[5] = ((body.size ushr 16) and 0xFF).toByte()
    out[6] = ((body.size ushr 8) and 0xFF).toByte()
    out[7] = (body.size and 0xFF).toByte()
    System.arraycopy(body, 0, out, 10, body.size)
    return out
  }

  private fun encodeUtf16LeWithBom(text: String): ByteArray {
    val baos = ByteArrayOutputStream(2 + text.length * 2)
    baos.write(0xFF)
    baos.write(0xFE)
    for (ch in text) {
      val code = ch.code
      baos.write(code and 0xFF)
      baos.write((code ushr 8) and 0xFF)
    }
    return baos.toByteArray()
  }

  private fun buildId3TextFrame(frameId: String, text: String): ByteArray {
    val u16 = encodeUtf16LeWithBom(text)
    val body = ByteArray(1 + u16.size)
    body[0] = 0x01
    System.arraycopy(u16, 0, body, 1, u16.size)
    return buildId3v23Frame(frameId, body)
  }

  private fun buildId3UsltFrame(lyrics: String): ByteArray {
    val u16 = encodeUtf16LeWithBom(lyrics)
    val body = ByteArray(8 + u16.size)
    body[0] = 0x01
    body[1] = 'e'.code.toByte()
    body[2] = 'n'.code.toByte()
    body[3] = 'g'.code.toByte()
    body[4] = 0xFF.toByte()
    body[5] = 0xFE.toByte()
    body[6] = 0x00
    body[7] = 0x00
    System.arraycopy(u16, 0, body, 8, u16.size)
    return buildId3v23Frame("USLT", body)
  }

  private fun buildId3TxxxLyricsFrame(lyrics: String): ByteArray {
    val desc = encodeUtf16LeWithBom("LYRICS")
    val value = encodeUtf16LeWithBom(lyrics)
    val body = ByteArray(1 + desc.size + 2 + value.size)
    var p = 0
    body[p++] = 0x01
    System.arraycopy(desc, 0, body, p, desc.size); p += desc.size
    body[p++] = 0x00
    body[p++] = 0x00
    System.arraycopy(value, 0, body, p, value.size)
    return buildId3v23Frame("TXXX", body)
  }

  private fun buildId3ApicFrame(imageBytes: ByteArray, mimeRaw: String): ByteArray {
    val mime = if (mimeRaw == "image/png" || mimeRaw == "image/jpeg") mimeRaw else "image/jpeg"
    val mimeBytes = mime.toByteArray(StandardCharsets.US_ASCII)
    val body = ByteArray(4 + mimeBytes.size + imageBytes.size)
    var p = 0
    body[p++] = 0x00
    System.arraycopy(mimeBytes, 0, body, p, mimeBytes.size); p += mimeBytes.size
    body[p++] = 0x00
    body[p++] = 0x03
    body[p++] = 0x00
    System.arraycopy(imageBytes, 0, body, p, imageBytes.size)
    return buildId3v23Frame("APIC", body)
  }

  /**
   * Streaming MP4/M4A/ALAC updater: scans top-level box offsets, loads only `moov` in RAM,
   * rebuilds `udta.meta.ilst`, shifts `stco`/`co64` offsets if `moov` precedes `mdat`, and stream-copies `mdat`!
   */
  private fun writeMp4Copy(
    context: Context,
    mediaUri: Uri,
    outTempFile: File,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ) {
    // Stage source to a seekable local temp copy in cacheDir only when scanning MP4 boxes
    val srcCache = File(context.cacheDir, "mp4_src_${System.nanoTime()}.tmp")
    try {
      context.contentResolver.openInputStream(mediaUri)?.use { rawIn ->
        FileOutputStream(srcCache).use { fos -> copyStream(rawIn, fos); fos.flush() }
      } ?: throw IllegalStateException("Cannot read MP4/M4A stream")

      val totalLen = srcCache.length()
      val raf = java.io.RandomAccessFile(srcCache, "r")
      data class TopBox(val type: String, val start: Long, val size: Long, val hdrLen: Int)
      val boxes = ArrayList<TopBox>()
      raf.use { r ->
        var pos = 0L
        val hdr = ByteArray(16)
        while (pos + 8L <= totalLen) {
          r.seek(pos)
          if (r.read(hdr, 0, 8) != 8) break
          var size = readU32BE(hdr, 0).toLong() and 0xFFFFFFFFL
          val type = String(hdr, 4, 4, StandardCharsets.ISO_8859_1)
          var hdrLen = 8
          if (size == 1L && pos + 16L <= totalLen) {
            if (r.read(hdr, 8, 8) != 8) break
            size = (readU32BE(hdr, 8).toLong() shl 32) or (readU32BE(hdr, 12).toLong() and 0xFFFFFFFFL)
            hdrLen = 16
          } else if (size == 0L) {
            size = totalLen - pos
          }
          if (size < hdrLen || pos + size > totalLen) break
          boxes.add(TopBox(type, pos, size, hdrLen))
          pos += size
        }
      }

      val moovIdx = boxes.indexOfFirst { it.type == "moov" }
      val mdatIdx = boxes.indexOfFirst { it.type == "mdat" }
      if (moovIdx < 0) throw IllegalStateException("Missing moov box in M4A file")
      val moovBox = boxes[moovIdx]
      if (moovBox.size > 32L * 1024L * 1024L) throw IllegalStateException("M4A moov box too large")

      val oldMoov = ByteArray(moovBox.size.toInt())
      java.io.RandomAccessFile(srcCache, "r").use { r ->
        r.seek(moovBox.start)
        r.readFully(oldMoov)
      }
      val newMoov = rebuildMoovBox(oldMoov, req, resolvedArt)
      val delta = newMoov.size.toLong() - oldMoov.size.toLong()
      if (mdatIdx >= 0 && moovIdx < mdatIdx && delta != 0L) {
        shiftMp4Offsets(newMoov, delta)
      }

      java.io.RandomAccessFile(srcCache, "r").use { r ->
        FileOutputStream(outTempFile).buffered(65536).use { out ->
          val buf = ByteArray(65536)
          for (i in boxes.indices) {
            if (i == moovIdx) {
              out.write(newMoov)
            } else {
              val b = boxes[i]
              r.seek(b.start)
              var rem = b.size
              while (rem > 0L) {
                val n = r.read(buf, 0, minOf(buf.size.toLong(), rem).toInt())
                if (n <= 0) break
                out.write(buf, 0, n)
                rem -= n
              }
            }
          }
          out.flush()
        }
      }
    } finally {
      srcCache.delete()
    }
  }

  private fun rebuildMoovBox(
    oldMoov: ByteArray,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ): ByteArray {
    val children = readMp4ChildSlices(oldMoov, 8, oldMoov.size)
    val parts = ArrayList<ByteArray>()
    var foundUdta = false
    for ((type, slice) in children) {
      if (type == "udta") {
        foundUdta = true
        parts.add(rebuildUdtaBox(slice, req, resolvedArt))
      } else {
        parts.add(slice)
      }
    }
    if (!foundUdta) parts.add(rebuildUdtaBox(null, req, resolvedArt))
    return buildMp4Atom("moov", concatByteArrays(parts))
  }

  private fun rebuildUdtaBox(
    oldUdta: ByteArray?,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ): ByteArray {
    val parts = ArrayList<ByteArray>()
    var oldMeta: ByteArray? = null
    if (oldUdta != null && oldUdta.size >= 8) {
      for ((type, slice) in readMp4ChildSlices(oldUdta, 8, oldUdta.size)) {
        if (type == "meta") oldMeta = slice else parts.add(slice)
      }
    }
    parts.add(rebuildMetaBox(oldMeta, req, resolvedArt))
    return buildMp4Atom("udta", concatByteArrays(parts))
  }

  private fun rebuildMetaBox(
    oldMeta: ByteArray?,
    req: TagWriteRequest,
    resolvedArt: Pair<ByteArray, String>?
  ): ByteArray {
    var hdlr: ByteArray? = null
    val otherChildren = ArrayList<ByteArray>()
    val keptIlst = ArrayList<ByteArray>()

    val replace = HashSet<String>()
    if (!req.title.isNullOrBlank()) replace.add("\u00a9nam")
    if (!req.artist.isNullOrBlank()) replace.add("\u00a9ART")
    if (!req.album.isNullOrBlank()) replace.add("\u00a9alb")
    if (!req.genre.isNullOrBlank()) replace.add("\u00a9gen")
    if (req.year != null && req.year > 1900) replace.add("\u00a9day")
    if (req.lyrics != null) replace.add("\u00a9lyr")
    if (resolvedArt != null) replace.add("covr")

    if (oldMeta != null && oldMeta.size >= 12) {
      for ((type, slice) in readMp4ChildSlices(oldMeta, 12, oldMeta.size)) {
        when (type) {
          "hdlr" -> hdlr = slice
          "ilst" -> {
            for ((itemType, itemSlice) in readMp4ChildSlices(slice, 8, slice.size)) {
              if (!replace.contains(itemType)) keptIlst.add(itemSlice)
            }
          }
          "free" -> {}
          else -> otherChildren.add(slice)
        }
      }
    }

    if (!req.title.isNullOrBlank()) keptIlst.add(buildIlstDataAtom("\u00a9nam", 1, req.title.trim().toByteArray(StandardCharsets.UTF_8)))
    if (!req.artist.isNullOrBlank()) keptIlst.add(buildIlstDataAtom("\u00a9ART", 1, req.artist.trim().toByteArray(StandardCharsets.UTF_8)))
    if (!req.album.isNullOrBlank()) keptIlst.add(buildIlstDataAtom("\u00a9alb", 1, req.album.trim().toByteArray(StandardCharsets.UTF_8)))
    if (!req.genre.isNullOrBlank()) keptIlst.add(buildIlstDataAtom("\u00a9gen", 1, req.genre.trim().toByteArray(StandardCharsets.UTF_8)))
    if (req.year != null && req.year > 1900 && req.year < 2100) {
      keptIlst.add(buildIlstDataAtom("\u00a9day", 1, req.year.toString().toByteArray(StandardCharsets.UTF_8)))
    }
    if (!req.lyrics.isNullOrBlank()) {
      keptIlst.add(buildIlstDataAtom("\u00a9lyr", 1, req.lyrics.replace("\r\n", "\n").trim().toByteArray(StandardCharsets.UTF_8)))
    }
    if (resolvedArt != null) {
      val dataType = if (resolvedArt.second == "image/png") 14 else 13
      keptIlst.add(buildIlstDataAtom("covr", dataType, resolvedArt.first))
    }

    val ilst = buildMp4Atom("ilst", concatByteArrays(keptIlst))
    val hdlrBody = ByteArray(25).apply {
      this[8] = 'm'.code.toByte(); this[9] = 'd'.code.toByte(); this[10] = 'i'.code.toByte(); this[11] = 'r'.code.toByte()
      this[12] = 'a'.code.toByte(); this[13] = 'p'.code.toByte(); this[14] = 'p'.code.toByte(); this[15] = 'l'.code.toByte()
    }
    val resolvedHdlr = hdlr ?: buildMp4Atom("hdlr", hdlrBody)
    val parts = ArrayList<ByteArray>()
    parts.add(ByteArray(4))
    parts.add(resolvedHdlr)
    parts.addAll(otherChildren)
    parts.add(ilst)
    return buildMp4Atom("meta", concatByteArrays(parts))
  }

  private fun shiftMp4Offsets(moov: ByteArray, delta: Long) {
    fun walk(start: Int, end: Int) {
      var pos = start
      while (pos + 8 <= end) {
        val size = readU32BE(moov, pos)
        val type = String(moov, pos + 4, 4, StandardCharsets.ISO_8859_1)
        if (size < 8 || pos + size > end) break
        val body = pos + 8
        val boxEnd = pos + size
        if (type == "trak" || type == "mdia" || type == "minf" || type == "stbl") {
          walk(body, boxEnd)
        } else if (type == "stco" && body + 8 <= boxEnd) {
          val count = readU32BE(moov, body + 4)
          for (i in 0 until count) {
            val p = body + 8 + i * 4
            if (p + 4 > boxEnd) break
            val oldVal = readU32BE(moov, p).toLong() and 0xFFFFFFFFL
            val next = (oldVal + delta).toInt()
            moov[p] = ((next ushr 24) and 0xFF).toByte()
            moov[p + 1] = ((next ushr 16) and 0xFF).toByte()
            moov[p + 2] = ((next ushr 8) and 0xFF).toByte()
            moov[p + 3] = (next and 0xFF).toByte()
          }
        } else if (type == "co64" && body + 8 <= boxEnd) {
          val count = readU32BE(moov, body + 4)
          for (i in 0 until count) {
            val p = body + 8 + i * 8
            if (p + 8 > boxEnd) break
            val oldVal = (readU32BE(moov, p).toLong() shl 32) or (readU32BE(moov, p + 4).toLong() and 0xFFFFFFFFL)
            val next = oldVal + delta
            val hi = (next ushr 32).toInt()
            val lo = next.toInt()
            moov[p] = ((hi ushr 24) and 0xFF).toByte()
            moov[p + 1] = ((hi ushr 16) and 0xFF).toByte()
            moov[p + 2] = ((hi ushr 8) and 0xFF).toByte()
            moov[p + 3] = (hi and 0xFF).toByte()
            moov[p + 4] = ((lo ushr 24) and 0xFF).toByte()
            moov[p + 5] = ((lo ushr 16) and 0xFF).toByte()
            moov[p + 6] = ((lo ushr 8) and 0xFF).toByte()
            moov[p + 7] = (lo and 0xFF).toByte()
          }
        }
        pos = boxEnd
      }
    }
    walk(8, moov.size)
  }

  private fun readMp4ChildSlices(bytes: ByteArray, start: Int, end: Int): List<Pair<String, ByteArray>> {
    val out = ArrayList<Pair<String, ByteArray>>()
    var pos = start
    while (pos + 8 <= end) {
      val size = readU32BE(bytes, pos)
      val type = String(bytes, pos + 4, 4, StandardCharsets.ISO_8859_1)
      if (size < 8 || pos + size > end) break
      out.add(Pair(type, bytes.copyOfRange(pos, pos + size)))
      pos += size
    }
    return out
  }

  private fun buildMp4Atom(type: String, body: ByteArray): ByteArray {
    val total = 8 + body.size
    val out = ByteArray(total)
    out[0] = ((total ushr 24) and 0xFF).toByte()
    out[1] = ((total ushr 16) and 0xFF).toByte()
    out[2] = ((total ushr 8) and 0xFF).toByte()
    out[3] = (total and 0xFF).toByte()
    for (i in 0 until 4) out[4 + i] = type[i].code.toByte()
    System.arraycopy(body, 0, out, 8, body.size)
    return out
  }

  private fun buildIlstDataAtom(atomType: String, dataType: Int, valueBytes: ByteArray): ByteArray {
    val dataBody = ByteArray(8 + valueBytes.size)
    dataBody[0] = ((dataType ushr 24) and 0xFF).toByte()
    dataBody[1] = ((dataType ushr 16) and 0xFF).toByte()
    dataBody[2] = ((dataType ushr 8) and 0xFF).toByte()
    dataBody[3] = (dataType and 0xFF).toByte()
    System.arraycopy(valueBytes, 0, dataBody, 8, valueBytes.size)
    return buildMp4Atom(atomType, buildMp4Atom("data", dataBody))
  }

  private fun queryDisplayName(context: Context, uri: Uri): String? {
    return try {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) c.getString(0) else null
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun readFullyOrEof(input: InputStream, buf: ByteArray, off: Int, len: Int): Int {
    var total = 0
    while (total < len) {
      val n = input.read(buf, off + total, len - total)
      if (n <= 0) break
      total += n
    }
    return total
  }

  private fun skipExact(input: InputStream, bytesToSkip: Long) {
    var rem = bytesToSkip
    val sink = ByteArray(8192)
    while (rem > 0) {
      val n = input.read(sink, 0, minOf(sink.size.toLong(), rem).toInt())
      if (n <= 0) break
      rem -= n
    }
  }

  private fun copyStream(input: InputStream, output: OutputStream) {
    val buf = ByteArray(65536)
    while (true) {
      val n = input.read(buf)
      if (n <= 0) break
      output.write(buf, 0, n)
    }
  }

  private fun concatByteArrays(parts: List<ByteArray>): ByteArray {
    var total = 0
    for (p in parts) total += p.size
    val out = ByteArray(total)
    var pos = 0
    for (p in parts) {
      System.arraycopy(p, 0, out, pos, p.size)
      pos += p.size
    }
    return out
  }

  private fun readU32BE(b: ByteArray, o: Int): Int =
    ((b[o].toInt() and 0xFF) shl 24) or
      ((b[o + 1].toInt() and 0xFF) shl 16) or
      ((b[o + 2].toInt() and 0xFF) shl 8) or
      (b[o + 3].toInt() and 0xFF)

  private fun readU32LE(b: ByteArray, o: Int): Int =
    (b[o].toInt() and 0xFF) or
      ((b[o + 1].toInt() and 0xFF) shl 8) or
      ((b[o + 2].toInt() and 0xFF) shl 16) or
      ((b[o + 3].toInt() and 0xFF) shl 24)

  private fun readU24BE(b: ByteArray, o: Int): Int =
    ((b[o].toInt() and 0xFF) shl 16) or
      ((b[o + 1].toInt() and 0xFF) shl 8) or
      (b[o + 2].toInt() and 0xFF)

  private fun readSyncSafe32(b: ByteArray, o: Int): Int =
    ((b[o].toInt() and 0x7F) shl 21) or
      ((b[o + 1].toInt() and 0x7F) shl 14) or
      ((b[o + 2].toInt() and 0x7F) shl 7) or
      (b[o + 3].toInt() and 0x7F)

  private fun writeSyncSafe32(b: ByteArray, o: Int, value: Int) {
    b[o] = ((value ushr 21) and 0x7F).toByte()
    b[o + 1] = ((value ushr 14) and 0x7F).toByte()
    b[o + 2] = ((value ushr 7) and 0x7F).toByte()
    b[o + 3] = (value and 0x7F).toByte()
  }

  private fun writeU32LEStream(out: ByteArrayOutputStream, value: Int) {
    out.write(value and 0xFF)
    out.write((value ushr 8) and 0xFF)
    out.write((value ushr 16) and 0xFF)
    out.write((value ushr 24) and 0xFF)
  }

  private fun writeU32BEStream(out: ByteArrayOutputStream, value: Int) {
    out.write((value ushr 24) and 0xFF)
    out.write((value ushr 16) and 0xFF)
    out.write((value ushr 8) and 0xFF)
    out.write(value and 0xFF)
  }

  private fun indexOfByte(arr: ByteArray, target: Byte, start: Int): Int {
    for (i in start until arr.size) if (arr[i] == target) return i
    return -1
  }

  private fun findNullTerm(arr: ByteArray, start: Int, enc: Int): Int {
    if (enc == 1 || enc == 2) {
      var i = start
      while (i + 1 < arr.size) {
        if (arr[i] == 0.toByte() && arr[i + 1] == 0.toByte()) return i
        i += 2
      }
      return arr.size
    }
    for (i in start until arr.size) if (arr[i] == 0.toByte()) return i
    return arr.size
  }
}

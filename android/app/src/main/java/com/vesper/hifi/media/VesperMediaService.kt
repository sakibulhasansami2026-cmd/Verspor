package com.vesper.hifi.media

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.media.audiofx.Equalizer
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Base64
import android.util.Size
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import com.vesper.hifi.MainActivity
import com.vesper.hifi.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.random.Random

/**
 * Standalone Android Foreground Media Playback Service:
 * - Owns native MediaPlayer + queue + 10-band AudioEffect Equalizer + MediaSessionCompat
 * - Continues playing seamlessly on Back button, Screen Off, and App Removal from Recents (stopWithTask="false")
 * - Drives Notification Panel MediaStyle card + Lock Screen popup/controls 2-way with WebView
 */
class VesperMediaService : Service() {

  data class NativeTrack(
    val id: String,
    val uri: String,
    val title: String,
    val artist: String,
    val album: String,
    val artUrl: String,
    val durationSec: Double
  )

  inner class LocalBinder : Binder() {
    fun getService(): VesperMediaService = this@VesperMediaService
  }

  private val binder = LocalBinder()
  private val artExecutor = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())
  private lateinit var mediaSession: MediaSessionCompat
  private lateinit var notificationManager: NotificationManager
  private lateinit var audioManager: AudioManager
  private var wakeLock: PowerManager.WakeLock? = null
  private var audioFocusRequest: AudioFocusRequest? = null

  private var mediaPlayer: MediaPlayer? = null
  private var equalizer: Equalizer? = null
  private var nativePlaybackActive = false
  private var isPrepared = false

  private val queue: MutableList<NativeTrack> = mutableListOf()
  private var currentIndex: Int = -1
  private var repeatMode: String = "folder"
  private var shuffleEnabled: Boolean = false
  private var playbackSpeed: Float = 1.0f
  private var pureMode: Boolean = true
  private var bandGainsDb: DoubleArray = DoubleArray(10) { 0.0 }
  private var pendingSeekMs: Int = 0
  private var desiredPlaying: Boolean = false

  var onMediaAction: ((action: String, seekSec: Double?) -> Unit)? = null
  var onNativeStateChanged: ((snapshotJson: String) -> Unit)? = null

  private var lastTrackId: String? = null
  private var lastArtUrl: String? = null
  private var cachedBitmap: Bitmap? = null
  private var isForegroundStarted = false

  private val positionSyncRunnable = object : Runnable {
    override fun run() {
      if (nativePlaybackActive && desiredPlaying && isPrepared) {
        publishCurrentNativeState(notifyUi = true)
      }
      if (nativePlaybackActive && desiredPlaying) {
        mainHandler.postDelayed(this, 500L)
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "VesperHiFi::PlaybackWakeLock").apply {
      setReferenceCounted(false)
    }
    ensureChannel()

    mediaSession = MediaSessionCompat(this, "VesperHiFiSession").apply {
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          if (nativePlaybackActive) resumeNative() else onMediaAction?.invoke("play", null)
        }

        override fun onPause() {
          if (nativePlaybackActive) pauseNative() else onMediaAction?.invoke("pause", null)
        }

        override fun onSkipToNext() {
          if (nativePlaybackActive) skipNextNative(fromUser = true) else onMediaAction?.invoke("next", null)
        }

        override fun onSkipToPrevious() {
          if (nativePlaybackActive) skipPrevNative() else onMediaAction?.invoke("prev", null)
        }

        override fun onSeekTo(pos: Long) {
          if (nativePlaybackActive) seekNativeMs(pos.toInt()) else onMediaAction?.invoke("seekto", pos / 1000.0)
        }

        override fun onStop() {
          if (nativePlaybackActive) {
            pauseNative()
            stopForegroundCompat()
          } else {
            onMediaAction?.invoke("pause", null)
            stopForegroundCompat()
          }
        }
      })
      isActive = true
    }
  }

  override fun onBind(intent: Intent?): IBinder = binder

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_PREV -> {
        if (nativePlaybackActive) skipPrevNative() else onMediaAction?.invoke("prev", null)
      }
      ACTION_PLAY_PAUSE -> {
        if (nativePlaybackActive) toggleNative() else onMediaAction?.invoke("toggle", null)
      }
      ACTION_NEXT -> {
        if (nativePlaybackActive) skipNextNative(fromUser = true) else onMediaAction?.invoke("next", null)
      }
      ACTION_STOP -> {
        if (nativePlaybackActive) pauseNative() else onMediaAction?.invoke("pause", null)
        stopForegroundCompat()
      }
    }
    return START_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // Keep foreground music service alive when user removes app from Recents!
    if (desiredPlaying && nativePlaybackActive) {
      val track = currentTrack()
      if (track != null) {
        publishMetadataAndNotification(
          track.title,
          track.artist,
          track.album,
          currentDurationMs(track),
          true,
          cachedBitmap
        )
      }
    }
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    mainHandler.removeCallbacks(positionSyncRunnable)
    releasePlayerAndEq()
    releaseWakeLock()
    artExecutor.shutdownNow()
    mediaSession.isActive = false
    mediaSession.release()
    super.onDestroy()
  }

  fun startNativeQueue(
    queueJson: String,
    startIndex: Int,
    startSec: Double,
    speed: Float,
    isPureMode: Boolean,
    bandGainsJson: String,
    mode: String,
    shuffle: Boolean
  ): Boolean {
    val parsedQueue = mutableListOf<NativeTrack>()
    try {
      val arr = JSONArray(queueJson)
      for (i in 0 until arr.length()) {
        val o = arr.optJSONObject(i) ?: continue
        val uri = o.optString("uri", "")
        if (uri.isEmpty()) continue
        parsedQueue.add(
          NativeTrack(
            id = o.optString("id", "trk-$i"),
            uri = uri,
            title = o.optString("title", "Unknown Track"),
            artist = o.optString("artist", "Unknown Artist"),
            album = o.optString("album", ""),
            artUrl = o.optString("artUrl", ""),
            durationSec = o.optDouble("durationSec", 180.0).coerceAtLeast(1.0)
          )
        )
      }
    } catch (_: Exception) {
      return false
    }

    if (parsedQueue.isEmpty()) return false

    queue.clear()
    queue.addAll(parsedQueue)
    currentIndex = startIndex.coerceIn(0, queue.size - 1)
    repeatMode = mode.ifBlank { "folder" }
    shuffleEnabled = shuffle
    playbackSpeed = speed.coerceIn(0.5f, 2.0f)
    pureMode = isPureMode
    parseBandGains(bandGainsJson)

    nativePlaybackActive = true
    pendingSeekMs = (startSec * 1000.0).toInt().coerceAtLeast(0)
    desiredPlaying = true
    return prepareAndStartCurrentTrack()
  }

  fun controlNativePlayback(action: String, value: Double, extraJson: String): Boolean {
    when (action) {
      "play" -> {
        if (!nativePlaybackActive && queue.isNotEmpty()) {
          desiredPlaying = true
          return prepareAndStartCurrentTrack()
        }
        resumeNative()
        return true
      }
      "pause" -> {
        pauseNative()
        return true
      }
      "toggle" -> {
        toggleNative()
        return true
      }
      "seek" -> {
        seekNativeMs((value * 1000.0).toInt())
        return true
      }
      "next" -> {
        skipNextNative(fromUser = true)
        return true
      }
      "prev" -> {
        skipPrevNative()
        return true
      }
      "speed" -> {
        playbackSpeed = value.toFloat().coerceIn(0.5f, 2.0f)
        applyPlaybackParams()
        publishCurrentNativeState(notifyUi = false)
        return true
      }
      "dsp" -> {
        try {
          val obj = JSONObject(extraJson)
          pureMode = obj.optBoolean("pureMode", true)
          playbackSpeed = obj.optDouble("speed", playbackSpeed.toDouble()).toFloat().coerceIn(0.5f, 2.0f)
          if (obj.has("bandGains")) {
            parseBandGains(obj.getJSONArray("bandGains").toString())
          }
          if (obj.has("repeatMode")) {
            repeatMode = obj.optString("repeatMode", repeatMode)
          }
          if (obj.has("shuffle")) {
            shuffleEnabled = obj.optBoolean("shuffle", shuffleEnabled)
          }
        } catch (_: Exception) {
        }
        applyPlaybackParams()
        applyNativeEqualizer()
        publishCurrentNativeState(notifyUi = false)
        return true
      }
      "stop" -> {
        desiredPlaying = false
        nativePlaybackActive = false
        releasePlayerAndEq()
        releaseWakeLock()
        stopForegroundCompat()
        return true
      }
    }
    return false
  }

  fun getPlaybackSnapshotJson(): String {
    val track = currentTrack()
    val posSec = if (nativePlaybackActive && isPrepared) {
      try {
        (mediaPlayer?.currentPosition ?: pendingSeekMs).coerceAtLeast(0) / 1000.0
      } catch (_: Exception) {
        pendingSeekMs / 1000.0
      }
    } else {
      pendingSeekMs / 1000.0
    }
    val durSec = if (track != null) currentDurationMs(track) / 1000.0 else 0.0
    return JSONObject()
      .put("nativeActive", nativePlaybackActive)
      .put("trackId", track?.id ?: JSONObject.NULL)
      .put("positionSec", posSec)
      .put("durationSec", durSec)
      .put("isPlaying", desiredPlaying && nativePlaybackActive)
      .toString()
  }

  private fun currentTrack(): NativeTrack? = queue.getOrNull(currentIndex)

  private fun currentDurationMs(track: NativeTrack): Long {
    val mpDur = if (isPrepared) {
      try {
        mediaPlayer?.duration ?: 0
      } catch (_: Exception) {
        0
      }
    } else {
      0
    }
    return if (mpDur > 500) mpDur.toLong() else (track.durationSec * 1000.0).toLong().coerceAtLeast(1000L)
  }

  private fun resolvePlaybackUri(rawUri: String): Uri {
    if (rawUri.contains("/vesper-media/")) {
      val msId = rawUri.substringAfterLast("/vesper-media/").toLongOrNull()
      if (msId != null) {
        return ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, msId)
      }
    }
    return Uri.parse(rawUri)
  }

  private fun prepareAndStartCurrentTrack(): Boolean {
    val track = currentTrack() ?: return false
    isPrepared = false
    releasePlayerAndEq()
    requestAudioFocus()
    acquireWakeLock()

    val mp = MediaPlayer()
    mediaPlayer = mp
    mp.setAudioAttributes(
      AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build()
    )

    try {
      val resolvedUri = resolvePlaybackUri(track.uri)
      mp.setDataSource(applicationContext, resolvedUri)
      mp.setOnPreparedListener { preparedMp ->
        isPrepared = true
        if (pendingSeekMs > 0) {
          val maxMs = (preparedMp.duration - 250).coerceAtLeast(0)
          preparedMp.seekTo(pendingSeekMs.coerceIn(0, maxMs))
        }
        pendingSeekMs = 0
        applyPlaybackParams()
        setupEqualizer(preparedMp.audioSessionId)
        if (desiredPlaying) {
          preparedMp.start()
          startPositionLoop()
        }
        publishCurrentNativeState(notifyUi = true)
      }
      mp.setOnCompletionListener {
        handleNativeTrackCompletion()
      }
      mp.setOnErrorListener { _, _, _ ->
        isPrepared = false
        desiredPlaying = false
        releaseWakeLock()
        publishCurrentNativeState(notifyUi = true)
        true
      }
      mp.prepareAsync()
      publishTrackMetadataQuick(track)
      return true
    } catch (_: Exception) {
      releasePlayerAndEq()
      releaseWakeLock()
      return false
    }
  }

  private fun toggleNative() {
    if (desiredPlaying) pauseNative() else resumeNative()
  }

  private fun resumeNative() {
    val track = currentTrack() ?: return
    desiredPlaying = true
    requestAudioFocus()
    acquireWakeLock()
    val mp = mediaPlayer
    if (mp != null && isPrepared) {
      try {
        if (!mp.isPlaying) {
          applyPlaybackParams()
          mp.start()
        }
        startPositionLoop()
        publishCurrentNativeState(notifyUi = true)
      } catch (_: Exception) {
        prepareAndStartCurrentTrack()
      }
    } else if (mp == null) {
      prepareAndStartCurrentTrack()
    } else {
      publishTrackMetadataQuick(track)
    }
  }

  private fun pauseNative() {
    desiredPlaying = false
    mainHandler.removeCallbacks(positionSyncRunnable)
    val mp = mediaPlayer
    if (mp != null && isPrepared) {
      try {
        if (mp.isPlaying) mp.pause()
      } catch (_: Exception) {
      }
    }
    releaseWakeLock()
    publishCurrentNativeState(notifyUi = true)
  }

  private fun seekNativeMs(targetMs: Int) {
    val track = currentTrack() ?: return
    val durMs = currentDurationMs(track).toInt().coerceAtLeast(1000)
    val clamped = targetMs.coerceIn(0, (durMs - 150).coerceAtLeast(0))
    pendingSeekMs = clamped
    val mp = mediaPlayer
    if (mp != null && isPrepared) {
      try {
        mp.seekTo(clamped)
        // Guarantee seeking to 0:00 never stalls or pauses an active playback session
        if (desiredPlaying && !mp.isPlaying) {
          mp.start()
        }
      } catch (_: Exception) {
      }
    }
    publishCurrentNativeState(notifyUi = true)
  }

  private fun skipNextNative(fromUser: Boolean) {
    if (queue.isEmpty()) return
    if (!fromUser && repeatMode == "one") {
      seekNativeMs(0)
      if (!desiredPlaying) resumeNative()
      return
    }
    if (!fromUser && repeatMode == "once") {
      pauseNative()
      seekNativeMs(0)
      return
    }
    if (shuffleEnabled && queue.size > 1) {
      var nextIdx = Random.nextInt(queue.size)
      if (nextIdx == currentIndex) nextIdx = (currentIndex + 1) % queue.size
      currentIndex = nextIdx
    } else if (currentIndex + 1 < queue.size) {
      currentIndex += 1
    } else if (repeatMode == "all" || repeatMode == "folder" || fromUser) {
      currentIndex = 0
    } else {
      pauseNative()
      seekNativeMs(0)
      return
    }
    pendingSeekMs = 0
    desiredPlaying = true
    prepareAndStartCurrentTrack()
  }

  private fun skipPrevNative() {
    if (queue.isEmpty()) return
    val posMs = if (isPrepared) {
      try {
        mediaPlayer?.currentPosition ?: 0
      } catch (_: Exception) {
        0
      }
    } else {
      0
    }
    if (posMs > 4000) {
      seekNativeMs(0)
      return
    }
    currentIndex = if (currentIndex > 0) currentIndex - 1 else queue.size - 1
    pendingSeekMs = 0
    desiredPlaying = true
    prepareAndStartCurrentTrack()
  }

  private fun handleNativeTrackCompletion() {
    skipNextNative(fromUser = false)
  }

  private fun applyPlaybackParams() {
    val mp = mediaPlayer ?: return
    if (!isPrepared) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        val currentParams = mp.playbackParams ?: PlaybackParams()
        currentParams.speed = playbackSpeed
        mp.playbackParams = currentParams
      } catch (_: Exception) {
      }
    }
  }

  private fun setupEqualizer(audioSessionId: Int) {
    try {
      equalizer?.release()
      equalizer = Equalizer(0, audioSessionId)
      applyNativeEqualizer()
    } catch (_: Exception) {
      equalizer = null
    }
  }

  private fun applyNativeEqualizer() {
    val eq = equalizer ?: return
    try {
      eq.enabled = !pureMode
      if (pureMode) return
      val numBands = eq.numberOfBands.toInt()
      val range = eq.bandLevelRange
      val minLevel = range[0].toInt()
      val maxLevel = range[1].toInt()
      for (b in 0 until numBands) {
        val mappedIdx = ((b.toDouble() / numBands.coerceAtLeast(1)) * bandGainsDb.size).toInt()
          .coerceIn(0, bandGainsDb.size - 1)
        val millibels = (bandGainsDb[mappedIdx] * 100.0).toInt().coerceIn(minLevel, maxLevel)
        eq.setBandLevel(b.toShort(), millibels.toShort())
      }
    } catch (_: Exception) {
    }
  }

  private fun parseBandGains(jsonStr: String) {
    try {
      val arr = JSONArray(jsonStr)
      for (i in 0 until minOf(arr.length(), bandGainsDb.size)) {
        bandGainsDb[i] = arr.optDouble(i, 0.0)
      }
    } catch (_: Exception) {
    }
  }

  private fun startPositionLoop() {
    mainHandler.removeCallbacks(positionSyncRunnable)
    mainHandler.postDelayed(positionSyncRunnable, 500L)
  }

  private fun publishTrackMetadataQuick(track: NativeTrack) {
    updateTrackArtAndNotify(
      trackId = track.id,
      title = track.title,
      artist = track.artist,
      album = track.album,
      artUrl = track.artUrl,
      durationMs = (track.durationSec * 1000.0).toLong().coerceAtLeast(1000L),
      positionMs = pendingSeekMs.toLong(),
      isPlaying = desiredPlaying
    )
  }

  private fun publishCurrentNativeState(notifyUi: Boolean) {
    val track = currentTrack() ?: return
    val posMs = if (isPrepared) {
      try {
        (mediaPlayer?.currentPosition ?: pendingSeekMs).toLong().coerceAtLeast(0L)
      } catch (_: Exception) {
        pendingSeekMs.toLong()
      }
    } else {
      pendingSeekMs.toLong()
    }
    val durMs = currentDurationMs(track)
    updateTrackArtAndNotify(
      trackId = track.id,
      title = track.title,
      artist = track.artist,
      album = track.album,
      artUrl = track.artUrl,
      durationMs = durMs,
      positionMs = posMs,
      isPlaying = desiredPlaying
    )
    if (notifyUi) {
      onNativeStateChanged?.invoke(getPlaybackSnapshotJson())
    }
  }

  fun updateFromWebPayload(payload: JSONObject) {
    if (nativePlaybackActive) return
    val trackId = payload.optString("id", "")
    if (trackId.isEmpty() || payload.isNull("id")) {
      stopForegroundCompat()
      return
    }
    val title = payload.optString("title", "Vesper Hi-Fi")
    val artist = payload.optString("artist", "Lossless Audio")
    val album = payload.optString("album", "")
    val artUrl = payload.optString("artUrl", "")
    val durationMs = (payload.optDouble("durationSec", 0.0) * 1000.0).toLong().coerceAtLeast(1000L)
    val positionMs = (payload.optDouble("positionSec", 0.0) * 1000.0).toLong().coerceAtLeast(0L)
    val isPlaying = payload.optBoolean("isPlaying", false)
    updateTrackArtAndNotify(trackId, title, artist, album, artUrl, durationMs, positionMs, isPlaying)
  }

  private fun updateTrackArtAndNotify(
    trackId: String,
    title: String,
    artist: String,
    album: String,
    artUrl: String,
    durationMs: Long,
    positionMs: Long,
    isPlaying: Boolean
  ) {
    val actions = PlaybackStateCompat.ACTION_PLAY or
      PlaybackStateCompat.ACTION_PAUSE or
      PlaybackStateCompat.ACTION_PLAY_PAUSE or
      PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
      PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
      PlaybackStateCompat.ACTION_SEEK_TO or
      PlaybackStateCompat.ACTION_STOP

    val playbackState = PlaybackStateCompat.Builder()
      .setActions(actions)
      .setState(
        if (isPlaying) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
        positionMs,
        if (isPlaying) playbackSpeed else 0.0f
      )
      .build()
    mediaSession.setPlaybackState(playbackState)

    val trackChanged = trackId != lastTrackId || artUrl != lastArtUrl
    lastTrackId = trackId
    lastArtUrl = artUrl

    if (trackChanged) {
      cachedBitmap = null
      publishMetadataAndNotification(title, artist, album, durationMs, isPlaying, null)
      if (artUrl.isNotEmpty()) {
        artExecutor.execute {
          val bmp = loadArtworkBitmap(artUrl)
          if (bmp != null) {
            mainHandler.post {
              if (lastTrackId == trackId) {
                cachedBitmap = bmp
                publishMetadataAndNotification(title, artist, album, durationMs, isPlaying, bmp)
              }
            }
          }
        }
      }
    } else {
      publishMetadataAndNotification(title, artist, album, durationMs, isPlaying, cachedBitmap)
    }
  }

  private fun publishMetadataAndNotification(
    title: String,
    artist: String,
    album: String,
    durationMs: Long,
    isPlaying: Boolean,
    artwork: Bitmap?
  ) {
    val metaBuilder = MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
      .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
      .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs)
    if (artwork != null) {
      metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork)
      metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, artwork)
    }
    mediaSession.setMetadata(metaBuilder.build())

    val notification = buildMediaNotification(title, artist, album, isPlaying, artwork)
    if (isPlaying && !isForegroundStarted) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      isForegroundStarted = true
    } else {
      notificationManager.notify(NOTIFICATION_ID, notification)
    }
  }

  private fun buildMediaNotification(
    title: String,
    artist: String,
    album: String,
    isPlaying: Boolean,
    artwork: Bitmap?
  ): Notification {
    val openAppIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val contentPi = PendingIntent.getActivity(
      this,
      0,
      openAppIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val prevPi = serviceActionPi(ACTION_PREV, 101)
    val playPausePi = serviceActionPi(ACTION_PLAY_PAUSE, 102)
    val nextPi = serviceActionPi(ACTION_NEXT, 103)

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_notification_music)
      .setContentTitle(title)
      .setContentText(artist)
      .setSubText(album)
      .setLargeIcon(artwork)
      .setContentIntent(contentPi)
      .setOngoing(isPlaying)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .addAction(android.R.drawable.ic_media_previous, "Previous", prevPi)
      .addAction(
        if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
        if (isPlaying) "Pause" else "Play",
        playPausePi
      )
      .addAction(android.R.drawable.ic_media_next, "Next", nextPi)
      .setStyle(
        MediaStyle()
          .setMediaSession(mediaSession.sessionToken)
          .setShowActionsInCompactView(0, 1, 2)
      )
      .build()
  }

  private fun serviceActionPi(action: String, reqCode: Int): PendingIntent {
    val intent = Intent(this, VesperMediaService::class.java).apply { this.action = action }
    return PendingIntent.getService(
      this,
      reqCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun loadArtworkBitmap(artUrl: String): Bitmap? {
    return try {
      when {
        artUrl.startsWith("data:image/") -> {
          val base64Idx = artUrl.indexOf("base64,")
          if (base64Idx < 0) return null
          val raw = Base64.decode(artUrl.substring(base64Idx + 7), Base64.DEFAULT)
          BitmapFactory.decodeByteArray(raw, 0, raw.size)
        }
        artUrl.contains("/vesper-art/") -> {
          val albumId = artUrl.substringAfterLast("/vesper-art/").toLongOrNull() ?: return null
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val albumUri = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId)
            contentResolver.loadThumbnail(albumUri, Size(512, 512), null)
          } else {
            val legacyUri = Uri.parse("content://media/external/audio/albumart/$albumId")
            contentResolver.openInputStream(legacyUri)?.use { BitmapFactory.decodeStream(it) }
          }
        }
        artUrl.startsWith("content://") -> {
          contentResolver.openInputStream(Uri.parse(artUrl))?.use { BitmapFactory.decodeStream(it) }
        }
        else -> null
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun requestAudioFocus() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (audioFocusRequest == null) {
        audioFocusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
              .build()
          )
          .build()
      }
      audioFocusRequest?.let { audioManager.requestAudioFocus(it) }
    }
  }

  private fun acquireWakeLock() {
    try {
      if (wakeLock?.isHeld == false) {
        wakeLock?.acquire(4 * 60 * 60 * 1000L)
      }
    } catch (_: Exception) {
    }
  }

  private fun releaseWakeLock() {
    try {
      if (wakeLock?.isHeld == true) {
        wakeLock?.release()
      }
    } catch (_: Exception) {
    }
  }

  private fun releasePlayerAndEq() {
    try {
      equalizer?.release()
    } catch (_: Exception) {
    }
    equalizer = null
    try {
      mediaPlayer?.release()
    } catch (_: Exception) {
    }
    mediaPlayer = null
    isPrepared = false
  }

  private fun stopForegroundCompat() {
    if (isForegroundStarted) {
      stopForeground(STOP_FOREGROUND_REMOVE)
      isForegroundStarted = false
    } else {
      notificationManager.cancel(NOTIFICATION_ID)
    }
  }

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        getString(R.string.playback_channel_name),
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = getString(R.string.playback_channel_desc)
        setShowBadge(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      notificationManager.createNotificationChannel(channel)
    }
  }

  companion object {
    const val CHANNEL_ID = "vesper_playback"
    const val NOTIFICATION_ID = 7001
    const val ACTION_PREV = "com.vesper.hifi.action.PREV"
    const val ACTION_PLAY_PAUSE = "com.vesper.hifi.action.PLAY_PAUSE"
    const val ACTION_NEXT = "com.vesper.hifi.action.NEXT"
    const val ACTION_STOP = "com.vesper.hifi.action.STOP"
  }
}

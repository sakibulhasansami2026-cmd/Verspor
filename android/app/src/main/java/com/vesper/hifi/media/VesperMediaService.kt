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
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Android Foreground Media Playback Service:
 * - Renders the native Notification Panel MediaStyle player (artwork, title, artist, seekbar, transport)
 * - Powers the Android Lock Screen media popup/widget via MediaSessionCompat
 * - Keeps lossless playback alive when the screen turns off or app is backgrounded
 */
class VesperMediaService : Service() {

  inner class LocalBinder : Binder() {
    fun getService(): VesperMediaService = this@VesperMediaService
  }

  private val binder = LocalBinder()
  private val artExecutor = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())
  private lateinit var mediaSession: MediaSessionCompat
  private lateinit var notificationManager: NotificationManager

  var onMediaAction: ((action: String, seekSec: Double?) -> Unit)? = null

  private var lastTrackId: String? = null
  private var lastArtUrl: String? = null
  private var cachedBitmap: Bitmap? = null
  private var isForegroundStarted = false

  override fun onCreate() {
    super.onCreate()
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    ensureChannel()

    mediaSession = MediaSessionCompat(this, "VesperHiFiSession").apply {
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          onMediaAction?.invoke("play", null)
        }

        override fun onPause() {
          onMediaAction?.invoke("pause", null)
        }

        override fun onSkipToNext() {
          onMediaAction?.invoke("next", null)
        }

        override fun onSkipToPrevious() {
          onMediaAction?.invoke("prev", null)
        }

        override fun onSeekTo(pos: Long) {
          onMediaAction?.invoke("seekto", pos / 1000.0)
        }

        override fun onStop() {
          onMediaAction?.invoke("pause", null)
          stopForegroundCompat()
        }
      })
      isActive = true
    }
  }

  override fun onBind(intent: Intent?): IBinder = binder

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_PREV -> onMediaAction?.invoke("prev", null)
      ACTION_PLAY_PAUSE -> onMediaAction?.invoke("toggle", null)
      ACTION_NEXT -> onMediaAction?.invoke("next", null)
      ACTION_STOP -> {
        onMediaAction?.invoke("pause", null)
        stopForegroundCompat()
      }
    }
    return START_STICKY
  }

  override fun onDestroy() {
    artExecutor.shutdownNow()
    mediaSession.isActive = false
    mediaSession.release()
    super.onDestroy()
  }

  fun updateFromWebPayload(payload: JSONObject) {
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
        if (isPlaying) 1.0f else 0.0f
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

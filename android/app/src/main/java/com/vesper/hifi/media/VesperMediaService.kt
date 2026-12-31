package com.vesper.hifi.media

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothHeadset
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.hardware.usb.UsbManager
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.media.audiofx.AudioEffect
import android.media.audiofx.Equalizer
import android.media.audiofx.Virtualizer
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.MediaStore
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Base64
import android.util.Size
import androidx.core.app.NotificationCompat
import androidx.media.VolumeProviderCompat
import androidx.media.app.NotificationCompat.MediaStyle
import androidx.media.session.MediaButtonReceiver
import com.vesper.hifi.MainActivity
import com.vesper.hifi.R
import com.vesper.hifi.tile.VesperTilePrefs
import com.vesper.hifi.usb.UsbUacHardwareController
import com.vesper.hifi.widget.VesperWidgetUpdater
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import kotlin.random.Random

/**
 * Standalone Android Foreground Media Playback Service:
 * - Primary VesperPcmDspEngine (AudioTrack + 64-bit DSP: GEQ, PEQ, MSEB, Bass Boost,
 *   Virtualizer, Crossfeed, Mono, Channel Swap, Balance, Loudness, Limiter, Speed, Pure Bypass)
 *   with automatic MediaPlayer fallback
 * - HiBy-style USB UAC1/UAC2 hardware volume control & VolumeProviderCompat routing
 * - Immediate auto-pause on Bluetooth/wired earbuds/USB DAC disconnect (BECOMING_NOISY)
 * - Clean AudioFocus lifecycle so paused playback NEVER auto-resumes on app reopen
 */
class VesperMediaService : Service() {

  data class NativeTrack(
    val id: String,
    val uri: String,
    val title: String,
    val artist: String,
    val album: String,
    val artUrl: String,
    val durationSec: Double,
    val specLine: String = ""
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
  private lateinit var usbUacController: UsbUacHardwareController
  private lateinit var dspEngine: VesperPcmDspEngine
  private var wakeLock: PowerManager.WakeLock? = null
  private var audioFocusRequest: AudioFocusRequest? = null

  private var mediaPlayer: MediaPlayer? = null
  private var equalizer: Equalizer? = null
  private var virtualizer: Virtualizer? = null
  private var equalizerSessionId: Int = AudioManager.AUDIO_SESSION_ID_GENERATE
  private var activeEffectSessionId: Int = AudioManager.AUDIO_SESSION_ID_GENERATE
  private var usingDspEngine = true
  private var nativePlaybackActive = false
  private var isPrepared = false
  private var mediaPlayerHasCustomParams = false
  private var gaplessPlayback = true

  private val queue: MutableList<NativeTrack> = mutableListOf()
  private var currentIndex: Int = -1
  private var repeatMode: String = "folder"
  private var shuffleEnabled: Boolean = false
  private var playbackSpeed: Float = 1.0f

  private fun sanitizePlaybackSpeed(raw: Double, fallback: Float = 1.0f): Float {
    val safeFallback = if (fallback.isFinite()) fallback.coerceIn(0.5f, 2.0f) else 1.0f
    return if (raw.isFinite()) raw.toFloat().coerceIn(0.5f, 2.0f) else safeFallback
  }
  private var pureMode: Boolean = true
  private var bandGainsDb: DoubleArray = DoubleArray(10) { 0.0 }
  private var currentDspConfig = VesperPcmDspEngine.DspConfig()
  private var usbExclusiveMode: Boolean = true
  private var ignoreAudioFocus: Boolean = false
  private var otherAppAudioMode: String = "pause"
  @Volatile private var duckedByFocus: Boolean = false
  private var volumeInterceptEnabled: Boolean = false
  private var volumeLongPressSkipEnabled: Boolean = false
  private var pendingSeekMs: Int = 0
  private var desiredPlaying: Boolean = false
  private var userPausedExplicitly: Boolean = false
  private var pausedByTransientFocus: Boolean = false
  private var audioFocusGranted: Boolean = false
  private var audioFocusBuiltForPause: Boolean? = null

  var onMediaAction: ((action: String, seekSec: Double?) -> Unit)? = null
  var onNativeStateChanged: ((snapshotJson: String) -> Unit)? = null
  var onHardwareVolumeChanged: ((step100: Int, showHud: Boolean) -> Unit)? = null

  private var lastTrackId: String? = null
  private var lastTitle: String? = null
  private var lastArtist: String? = null
  private var lastAlbum: String? = null
  private var lastArtUrl: String? = null
  private var lastSpecLine: String = ""
  private var cachedBitmap: Bitmap? = null
  private var fallbackBrandBitmap: Bitmap? = null
  private var isForegroundStarted = false
  private var lastPlaybackStateUpdateMs: Long = 0L
  private var lastPlaybackStatePlaying: Boolean? = null
  private var lastNotifiedTrackId: String? = null
  private var lastNotifiedTitle: String? = null
  private var lastNotifiedArtist: String? = null
  private var lastNotifiedAlbum: String? = null
  private var lastNotifiedPlaying: Boolean? = null
  private var lastNotifiedArtwork: Bitmap? = null
  private var lastNotifiedDurationMs: Long = -1L
  private var lastNotifiedSubtitle: String? = null
  private var lastNotifiedSubText: String? = null
  private var lastNotifiedEqLabel: String? = null
  private var liveLyricLine: String = ""
  private var liveLyricsEnabled: Boolean = true
  private var activeEqPresetName: String = "Flat Reference"
  private var crossfadeSec: Double = 0.0
  private var activeSleepFadeFactor: Double = 1.0
  private var crossfadeFadeInUntilMs: Long = 0L
  @Volatile private var uiVisible: Boolean = true

  fun setUiVisible(visible: Boolean) {
    uiVisible = visible
    if (visible && nativePlaybackActive && desiredPlaying && isPrepared) {
      mainHandler.post {
        onNativeStateChanged?.invoke(getPlaybackSnapshotJson())
      }
    }
  }

  private fun resolveFocusMode(): String {
    return when (otherAppAudioMode) {
      "duck" -> "duck"
      "pause" -> "pause"
      "ignore" -> "ignore"
      else -> if (ignoreAudioFocus) "ignore" else "pause"
    }
  }

  private fun shouldKeepExclusiveUsbPlayback(): Boolean {
    if (resolveFocusMode() != "ignore") return false
    val hasPhysicalUsb = usbUacController.hasConnectedUsbDac()
    if (!usbExclusiveMode || !hasPhysicalUsb) return false
    val mode = try {
      audioManager.mode
    } catch (_: Exception) {
      AudioManager.MODE_NORMAL
    }
    if (mode == AudioManager.MODE_RINGTONE || mode == AudioManager.MODE_IN_CALL) {
      return false
    }
    // Only ignore AudioFocus when Direct NDK USB is actively streaming AND user explicitly chose "ignore"
    return desiredPlaying && dspEngine.isDirectUsbActive()
  }

  private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    val focusMode = resolveFocusMode()
    if (focusMode == "ignore" || shouldKeepExclusiveUsbPlayback()) {
      return@OnAudioFocusChangeListener
    }
    when (focusChange) {
      AudioManager.AUDIOFOCUS_LOSS -> {
        // Permanent audio focus loss (another music app started, user started long playback elsewhere):
        // Pause playback completely
        audioFocusGranted = false
        mainHandler.post {
          pausedByTransientFocus = false
          duckedByFocus = false
          dspEngine.setDuckGainFactor(1.0)
          try {
            mediaPlayer?.setVolume(1.0f, 1.0f)
          } catch (_: Exception) {
          }
          if (nativePlaybackActive && desiredPlaying) {
            pauseNative(userInitiated = true)
          } else if (!nativePlaybackActive) {
            onMediaAction?.invoke("focus_pause", null)
          }
        }
      }
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
        // Transient audio focus loss without ducking (e.g. Facebook video, Instagram Reels, YouTube, phone call):
        // Music MUST PAUSE completely!
        mainHandler.post {
          duckedByFocus = false
          dspEngine.setDuckGainFactor(1.0)
          try {
            mediaPlayer?.setVolume(1.0f, 1.0f)
          } catch (_: Exception) {
          }
          if (nativePlaybackActive && desiredPlaying) {
            pausedByTransientFocus = true
            pauseNative(userInitiated = false)
          } else if (!nativePlaybackActive) {
            pausedByTransientFocus = true
            onMediaAction?.invoke("focus_pause", null)
          }
        }
      }
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
        // Transient loss with ducking permitted (e.g. notification sound, incoming message chime, navigation alert):
        // DO NOT PAUSE! Duck music volume smoothly so notification chime is clearly heard!
        mainHandler.post {
          duckedByFocus = true
          dspEngine.setDuckGainFactor(0.20)
          try {
            mediaPlayer?.setVolume(0.20f, 0.20f)
          } catch (_: Exception) {
          }
          if (!nativePlaybackActive) {
            onMediaAction?.invoke("focus_duck", null)
          }
        }
      }
      AudioManager.AUDIOFOCUS_GAIN -> {
        // Focus returned (Facebook video paused/ended, notification sound finished, phone call ended):
        audioFocusGranted = true
        mainHandler.post {
          val wasDucked = duckedByFocus
          val wasTransientPaused = pausedByTransientFocus
          duckedByFocus = false
          pausedByTransientFocus = false
          dspEngine.setDuckGainFactor(1.0)
          try {
            mediaPlayer?.setVolume(1.0f, 1.0f)
          } catch (_: Exception) {
          }
          if (nativePlaybackActive && wasTransientPaused && !userPausedExplicitly && currentTrack() != null) {
            resumeNative()
          } else if (!nativePlaybackActive) {
            if (wasDucked) {
              onMediaAction?.invoke("focus_restore", null)
            }
            if (wasTransientPaused) {
              onMediaAction?.invoke("focus_resume", null)
            }
          }
        }
      }
    }
  }

  private val noisyAndOutputReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      when (intent?.action) {
        AudioManager.ACTION_AUDIO_BECOMING_NOISY -> {
          handleBecomingNoisy("becoming_noisy")
        }
        Intent.ACTION_HEADSET_PLUG -> {
          val state = intent.getIntExtra("state", -1)
          if (state == 0) {
            handleBecomingNoisy("wired_headset_unplugged")
          }
        }
        BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED,
        BluetoothHeadset.ACTION_CONNECTION_STATE_CHANGED -> {
          val state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1)
          if (state == BluetoothProfile.STATE_DISCONNECTED || state == BluetoothProfile.STATE_DISCONNECTING) {
            handleBecomingNoisy("bluetooth_disconnected")
          }
        }
        UsbManager.ACTION_USB_DEVICE_DETACHED -> {
          onUsbDeviceDetached()
        }
      }
    }
  }

  private val outputDeviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
      val added = addedDevices ?: return
      val usbAdded = added.any { dev ->
        dev.type == AudioDeviceInfo.TYPE_USB_DEVICE || dev.type == AudioDeviceInfo.TYPE_USB_HEADSET
      }
      if (usbAdded) {
        onUsbAudioDevicesChanged()
      }
    }

    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
      val removed = removedDevices ?: return
      val nonUsbExternalRemoved = removed.any { dev ->
        when (dev.type) {
          AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
          AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
          AudioDeviceInfo.TYPE_WIRED_HEADSET,
          AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
          AudioDeviceInfo.TYPE_HEARING_AID -> true
          else -> Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && (
            dev.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
              dev.type == AudioDeviceInfo.TYPE_BLE_SPEAKER
            )
        }
      }
      val usbAlsaRemoved = removed.any { dev ->
        dev.type == AudioDeviceInfo.TYPE_USB_DEVICE || dev.type == AudioDeviceInfo.TYPE_USB_HEADSET
      }
      val physicalUsbStillPresent = usbUacController.findConnectedUsbAudioDevices().isNotEmpty()
      val physicalUsbGone = usbAlsaRemoved && !physicalUsbStillPresent && !dspEngine.isDirectUsbActive()
      if (nonUsbExternalRemoved || physicalUsbGone) {
        handleBecomingNoisy("audio_device_removed")
      }
      if (usbAlsaRemoved) {
        onUsbAudioDevicesChanged()
      }
    }
  }

  private val positionSyncRunnable = object : Runnable {
    override fun run() {
      if (nativePlaybackActive && desiredPlaying && isPrepared) {
        updateNativeCrossfadeVolumeEnvelope()
        publishCurrentNativeState(notifyUi = uiVisible, forceStateSync = false)
      }
      if (nativePlaybackActive && desiredPlaying) {
        mainHandler.postDelayed(this, if (uiVisible) 220L else 1000L)
      }
    }
  }

  private fun updateNativeCrossfadeVolumeEnvelope() {
    val activeCrossfadeSec = if (pureMode || currentDspConfig.pureMode) 0.0 else crossfadeSec
    val track = currentTrack()
    if (track == null || activeCrossfadeSec <= 0.5 || repeatMode == "one" || repeatMode == "once") {
      applyCombinedVolumeMultiplier(1.0)
      return
    }
    val durMs = currentDurationMs(track)
    if (durMs <= 18_000L) {
      applyCombinedVolumeMultiplier(1.0)
      return
    }
    val posMs = if (usingDspEngine) {
      dspEngine.getCurrentPositionMs().coerceAtLeast(0L)
    } else {
      try {
        (mediaPlayer?.currentPosition ?: 0).toLong().coerceAtLeast(0L)
      } catch (_: Exception) {
        0L
      }
    }
    val safeSpeed = sanitizePlaybackSpeed(playbackSpeed.toDouble(), 1.0f).toDouble()
    val xfMs = (activeCrossfadeSec * 1000.0 * safeSpeed).coerceIn(800.0, durMs * 0.25)
    val remMs = (durMs - posMs).coerceAtLeast(0L).toDouble()
    var xfFactor = 1.0
    if (remMs < xfMs) {
      val progress = (1.0 - remMs / xfMs).coerceIn(0.0, 1.0)
      xfFactor = (1.0 - progress * 0.82).coerceIn(0.18, 1.0)
    } else {
      val now = System.currentTimeMillis()
      val fadeWindowMs = (activeCrossfadeSec * 650.0).coerceIn(600.0, 3500.0)
      val remainingIn = crossfadeFadeInUntilMs - now
      if (remainingIn > 0L) {
        val t = (1.0 - remainingIn.toDouble() / fadeWindowMs).coerceIn(0.0, 1.0)
        xfFactor = (0.28 + t * 0.72).coerceIn(0.28, 1.0)
      }
    }
    applyCombinedVolumeMultiplier(xfFactor)
  }

  private fun applyCombinedVolumeMultiplier(crossfadeFactor: Double) {
    val combined = (activeSleepFadeFactor * crossfadeFactor).coerceIn(0.0, 1.0)
    dspEngine.setSleepFadeFactor(combined)
    val duckMult = if (duckedByFocus) 0.20f else 1.0f
    try {
      mediaPlayer?.setVolume(combined.toFloat() * duckMult, combined.toFloat() * duckMult)
    } catch (_: Exception) {
    }
  }

  override fun onCreate() {
    super.onCreate()
    activeInstance = this
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    usbUacController = UsbUacHardwareController(applicationContext)
    dspEngine = VesperPcmDspEngine(applicationContext, usbUacController).apply {
      onAudioTrackSessionChanged = { sessionId ->
        mainHandler.post {
          openAudioEffectSession(sessionId)
          syncSystemEqualizerForSession(sessionId)
        }
      }
    }

    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "VersporHiFi::PlaybackWakeLock").apply {
      setReferenceCounted(false)
    }
    ensureChannel()

    val mbrComponent = ComponentName(this, VesperMediaButtonReceiver::class.java)
    val mediaButtonPi = PendingIntent.getBroadcast(
      this,
      100,
      Intent(Intent.ACTION_MEDIA_BUTTON).setComponent(mbrComponent),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    mediaSession = MediaSessionCompat(this, "VersporHiFiSession", mbrComponent, mediaButtonPi).apply {
      setMediaButtonReceiver(mediaButtonPi)
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          if (nativePlaybackActive && currentTrack() != null) {
            resumeNative()
          } else if (lastTrackId != null) {
            onMediaAction?.invoke("play", null)
          }
        }

        override fun onPause() {
          if (nativePlaybackActive) {
            pauseNative(userInitiated = true)
          } else {
            onMediaAction?.invoke("pause", null)
          }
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
            pauseNative(userInitiated = true)
            stopForegroundCompat()
          } else {
            onMediaAction?.invoke("pause", null)
            stopForegroundCompat()
          }
        }
      })
      // Stay inactive until real playback begins so reopening app never triggers phantom BT/OS play
      isActive = false
    }

    val noisyFilter = IntentFilter().apply {
      addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      addAction(Intent.ACTION_HEADSET_PLUG)
      addAction(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED)
      addAction(BluetoothHeadset.ACTION_CONNECTION_STATE_CHANGED)
      addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(noisyAndOutputReceiver, noisyFilter, Context.RECEIVER_EXPORTED)
    } else {
      registerReceiver(noisyAndOutputReceiver, noisyFilter)
    }
    audioManager.registerAudioDeviceCallback(outputDeviceCallback, mainHandler)
  }

  override fun onBind(intent: Intent?): IBinder = binder

  fun handleBroadcastAction(intent: Intent) {
    mainHandler.post {
      dispatchIntentAction(intent)
    }
  }

  private fun dispatchIntentAction(intent: Intent?) {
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
        if (nativePlaybackActive) pauseNative(userInitiated = true) else onMediaAction?.invoke("pause", null)
        stopForegroundCompat()
      }
      ACTION_CYCLE_EQ_PRESET -> {
        handleCycleEqPresetAction()
      }
      Intent.ACTION_MEDIA_BUTTON -> {
        MediaButtonReceiver.handleIntent(mediaSession, intent)
      }
    }
  }

  private fun handleCycleEqPresetAction() {
    val cycled = VesperTilePrefs.cycleNextPreset(this)
    if (cycled != null) {
      pureMode = false
      activeEqPresetName = cycled.name
      for (i in 0 until minOf(bandGainsDb.size, cycled.gains.size)) {
        bandGainsDb[i] = cycled.gains[i]
      }
      currentDspConfig = currentDspConfig.copy(
        pureMode = false,
        eqEnabled = true,
        eqMode = "graphic",
        bandGains = bandGainsDb.copyOf()
      )
      if (nativePlaybackActive) {
        applyActiveDspAndParams()
        publishCurrentNativeState(notifyUi = false, forceStateSync = true)
      } else {
        refreshLiveOverlayNotification()
      }
    }
    onMediaAction?.invoke("cycle_eq", null)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    dispatchIntentAction(intent)
    if (desiredPlaying && nativePlaybackActive) {
      val track = currentTrack()
      if (track != null && !isForegroundStarted) {
        publishMetadataAndNotification(
          trackId = track.id,
          title = track.title,
          artist = track.artist,
          album = track.album,
          durationMs = currentDurationMs(track),
          isPlaying = true,
          artwork = cachedBitmap
        )
      }
    }
    return START_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // Keep foreground music service alive when user removes app from Recents whenever playing
    // or a native track is loaded so playback & notification resume cleanly without killing the engine.
    val track = currentTrack()
    if (desiredPlaying || (nativePlaybackActive && track != null)) {
      if (track != null) {
        if (desiredPlaying) {
          acquireWakeLock()
        }
        publishMetadataAndNotification(
          trackId = track.id,
          title = track.title,
          artist = track.artist,
          album = track.album,
          durationMs = currentDurationMs(track),
          isPlaying = desiredPlaying,
          artwork = cachedBitmap
        )
      }
    } else {
      stopForegroundCompat()
      stopSelf()
    }
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    if (activeInstance === this) {
      activeInstance = null
    }
    mainHandler.removeCallbacks(positionSyncRunnable)
    try {
      unregisterReceiver(noisyAndOutputReceiver)
    } catch (_: Exception) {
    }
    try {
      audioManager.unregisterAudioDeviceCallback(outputDeviceCallback)
    } catch (_: Exception) {
    }
    closeAudioEffectSession()
    dspEngine.release()
    releaseMediaPlayerFallback()
    usbUacController.release()
    abandonAudioFocusCompat()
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
    shuffle: Boolean,
    fullDspJson: String = "{}"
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
            durationSec = o.optDouble("durationSec", 180.0).coerceAtLeast(1.0),
            specLine = o.optString("specLine", "")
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
    playbackSpeed = sanitizePlaybackSpeed(speed.toDouble(), 1.0f)
    pureMode = isPureMode
    parseBandGains(bandGainsJson)

    currentDspConfig = parseMergedDspConfig(fullDspJson)

    nativePlaybackActive = true
    pendingSeekMs = (startSec * 1000.0).toInt().coerceAtLeast(0)
    desiredPlaying = true
    userPausedExplicitly = false
    pausedByTransientFocus = false
    activeSleepFadeFactor = 1.0
    crossfadeFadeInUntilMs = 0L
    dspEngine.setSleepFadeFactor(1.0)
    return prepareAndStartCurrentTrack()
  }

  fun controlNativePlayback(action: String, value: Double, extraJson: String): Boolean {
    when (action) {
      "play" -> {
        dspEngine.setSleepFadeFactor(1.0)
        try {
          mediaPlayer?.setVolume(1f, 1f)
        } catch (_: Exception) {
        }
        if (extraJson.isNotBlank() && extraJson.startsWith("{")) {
          try {
            val obj = JSONObject(extraJson)
            if (obj.has("startSec")) {
              val requestedSec = obj.optDouble("startSec", -1.0)
              if (requestedSec >= 0.0 && (!isPrepared || (usingDspEngine && !dspEngine.isPrepared()))) {
                pendingSeekMs = (requestedSec * 1000.0).toInt().coerceAtLeast(0)
              }
            }
          } catch (_: Exception) {
          }
        }
        if (!nativePlaybackActive && queue.isNotEmpty()) {
          nativePlaybackActive = true
          desiredPlaying = true
          userPausedExplicitly = false
          pausedByTransientFocus = false
          return prepareAndStartCurrentTrack()
        }
        resumeNative()
        return true
      }
      "pause" -> {
        pauseNative(userInitiated = true)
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
      "jump" -> {
        if (queue.isEmpty()) return false
        val targetIndex = value.toInt()
        if (targetIndex !in 0 until queue.size) return false
        currentIndex = targetIndex
        if (extraJson.isNotBlank() && extraJson.startsWith("{")) {
          try {
            val obj = JSONObject(extraJson)
            pureMode = obj.optBoolean("pureMode", pureMode)
            playbackSpeed = sanitizePlaybackSpeed(obj.optDouble("speed", playbackSpeed.toDouble()), playbackSpeed)
            if (obj.has("bandGains")) {
              parseBandGains(obj.getJSONArray("bandGains").toString())
            }
            if (obj.has("repeatMode")) {
              repeatMode = obj.optString("repeatMode", repeatMode)
            }
            if (obj.has("shuffle")) {
              shuffleEnabled = obj.optBoolean("shuffle", shuffleEnabled)
            }
            currentDspConfig = parseMergedDspConfig(extraJson)
          } catch (_: Exception) {
          }
        }
        nativePlaybackActive = true
        pendingSeekMs = 0
        desiredPlaying = true
        userPausedExplicitly = false
        pausedByTransientFocus = false
        dspEngine.setSleepFadeFactor(1.0)
        return prepareAndStartCurrentTrack(preserveAudioTrack = true)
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
        val prevSpeed = playbackSpeed
        playbackSpeed = sanitizePlaybackSpeed(value, playbackSpeed)
        currentDspConfig = currentDspConfig.copy(speed = playbackSpeed)
        applyActiveDspAndParams()
        val speedChanged = kotlin.math.abs(playbackSpeed - prevSpeed) > 0.005f
        publishCurrentNativeState(notifyUi = false, forceStateSync = speedChanged)
        return true
      }
      "dsp" -> {
        val prevSpeed = playbackSpeed
        try {
          val obj = JSONObject(extraJson)
          pureMode = obj.optBoolean("pureMode", pureMode)
          playbackSpeed = sanitizePlaybackSpeed(obj.optDouble("speed", playbackSpeed.toDouble()), playbackSpeed)
          if (obj.has("bandGains")) {
            parseBandGains(obj.getJSONArray("bandGains").toString())
          }
          if (obj.has("repeatMode")) {
            repeatMode = obj.optString("repeatMode", repeatMode)
          }
          if (obj.has("shuffle")) {
            shuffleEnabled = obj.optBoolean("shuffle", shuffleEnabled)
          }
          if (obj.has("usbExclusiveMode")) {
            usbExclusiveMode = obj.optBoolean("usbExclusiveMode", usbExclusiveMode) && usbUacController.hasConnectedUsbDac()
          }
          if (obj.has("gaplessPlayback")) {
            gaplessPlayback = obj.optBoolean("gaplessPlayback", gaplessPlayback)
          }
          if (obj.has("otherAppAudioMode")) {
            val modeVal = obj.optString("otherAppAudioMode", otherAppAudioMode)
            if (modeVal == "pause" || modeVal == "duck" || modeVal == "ignore") {
              otherAppAudioMode = modeVal
              ignoreAudioFocus = modeVal == "ignore"
            }
          } else if (obj.has("ignoreAudioFocus")) {
            ignoreAudioFocus = obj.optBoolean("ignoreAudioFocus", ignoreAudioFocus)
            otherAppAudioMode = if (ignoreAudioFocus) "ignore" else "pause"
          }
          if (resolveFocusMode() != "duck") {
            duckedByFocus = false
            dspEngine.setDuckGainFactor(1.0)
            try {
              mediaPlayer?.setVolume(1f, 1f)
            } catch (_: Exception) {
            }
          }
          if (audioFocusGranted && audioFocusBuiltForPause != (resolveFocusMode() == "pause")) {
            requestAudioFocus()
          }
          currentDspConfig = VesperPcmDspEngine.parseDspConfig(obj).copy(
            pureMode = pureMode,
            speed = playbackSpeed,
            gaplessPlayback = gaplessPlayback,
            ignoreAudioFocus = ignoreAudioFocus,
            otherAppAudioMode = otherAppAudioMode
          )
        } catch (_: Exception) {
        }
        applyActiveDspAndParams()
        usbUacController.syncUnityLockForPlayback(desiredPlaying, usbExclusiveMode)
        updateMediaSessionVolumeRouting()
        val speedChanged = kotlin.math.abs(playbackSpeed - prevSpeed) > 0.005f
        publishCurrentNativeState(notifyUi = false, forceStateSync = speedChanged)
        return true
      }
      "sleepfade" -> {
        val factor = value.coerceIn(0.0, 1.0)
        activeSleepFadeFactor = factor
        applyCombinedVolumeMultiplier(1.0)
        return true
      }
      "stop" -> {
        desiredPlaying = false
        userPausedExplicitly = true
        pausedByTransientFocus = false
        duckedByFocus = false
        nativePlaybackActive = false
        activeSleepFadeFactor = 1.0
        crossfadeFadeInUntilMs = 0L
        dspEngine.setSleepFadeFactor(1.0)
        dspEngine.setDuckGainFactor(1.0)
        closeAudioEffectSession()
        dspEngine.release()
        releaseMediaPlayerFallback()
        usbUacController.syncUnityLockForPlayback(false, usbExclusiveMode)
        abandonAudioFocusCompat()
        releaseWakeLock()
        mediaSession.isActive = false
        updateMediaSessionVolumeRouting()
        stopForegroundCompat()
        return true
      }
    }
    return false
  }

  fun setHardwareVolumeFromNative(
    step100: Int,
    vendorId: Int = 0,
    productId: Int = 0,
    exclusive: Boolean = usbExclusiveMode,
    showHud: Boolean = false
  ): Int {
    val effectiveExclusive = exclusive && usbUacController.hasConnectedUsbDac()
    val status = usbUacController.setHardwareVolume(step100, vendorId, productId, effectiveExclusive)
    updateMediaSessionVolumeRouting()
    onHardwareVolumeChanged?.invoke(status.step100, showHud)
    return status.step100
  }

  fun stepHardwareVolume(delta: Int, showHud: Boolean = true): Int {
    val cur = usbUacController.getCurrentStep()
    val next = (cur + delta).coerceIn(0, 100)
    return setHardwareVolumeFromNative(next, 0, 0, usbExclusiveMode, showHud)
  }

  fun getHardwareVolumeStep(): Int {
    return if (shouldInterceptHardwareVolumeKeys()) {
      usbUacController.getCurrentStep()
    } else {
      val minVol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        audioManager.getStreamMinVolume(AudioManager.STREAM_MUSIC)
      } else {
        0
      }
      val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
      val cur = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
      val span = (maxVol - minVol).coerceAtLeast(1)
      (((cur - minVol).toDouble() / span.toDouble()) * 100.0).toInt().coerceIn(0, 100)
    }
  }

  fun setVolumeInterceptEnabled(enabled: Boolean) {
    volumeInterceptEnabled = enabled
    updateMediaSessionVolumeRouting()
  }

  fun setVolumeLongPressSkipEnabled(enabled: Boolean) {
    volumeLongPressSkipEnabled = enabled
  }

  fun isVolumeLongPressSkipEnabled(): Boolean = volumeLongPressSkipEnabled

  fun isPlaybackActiveOrLoaded(): Boolean = desiredPlaying || mediaSession.isActive || nativePlaybackActive

  fun triggerSkipNextFromHardware() {
    mainHandler.post {
      if (nativePlaybackActive) skipNextNative(fromUser = true) else onMediaAction?.invoke("next", null)
    }
  }

  fun triggerSkipPrevFromHardware() {
    mainHandler.post {
      if (nativePlaybackActive) skipPrevNative() else onMediaAction?.invoke("prev", null)
    }
  }

  fun shouldInterceptHardwareVolumeKeys(): Boolean {
    if (!usbUacController.hasConnectedUsbDac()) return false
    if (!(usbExclusiveMode || volumeInterceptEnabled)) return false
    return usbUacController.isUacHardwareVolumeVerified() || (desiredPlaying && dspEngine.isDirectUsbActive())
  }

  fun getUsbHardwareStatusJson(): String {
    return usbUacController.getStatusJson(
      usbExclusive = usbExclusiveMode,
      driverPath = currentDspConfig.driverPath,
      bitPerfectMixerActive = dspEngine.isBitPerfectMixerActive(),
      mixerModeLabel = dspEngine.getMixerModeLabel(),
      activeOutputRateHz = dspEngine.getOutputSampleRateHz(),
      activeOutputBitDepth = dspEngine.getOutputBitDepth(),
      directUsbActive = dspEngine.isDirectUsbActive()
    )
  }

  fun onUsbAudioDevicesChanged() {
    val physicalUsbPresent = usbUacController.findConnectedUsbAudioDevices().isNotEmpty()
    if (dspEngine.isDirectUsbActive() && physicalUsbPresent) {
      // Direct NDK USB owns usbfs endpoints with kernel snd_usb_audio intentionally detached;
      // ALSA AudioDeviceInfo disappearance/reappearance must not tear down the active USB DAC stream.
      usbUacController.syncUnityLockForPlayback(desiredPlaying, usbExclusiveMode)
      updateMediaSessionVolumeRouting()
      return
    }
    val preferred = usbUacController.findPreferredUsbOutputDeviceInfo()
    if (preferred != null) {
      if (!dspEngine.hasSamePreferredDevice(preferred)) {
        dspEngine.forceDeviceRebind(preferred)
      }
    } else if (!physicalUsbPresent) {
      dspEngine.setPreferredDevice(null)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        mediaPlayer?.setPreferredDevice(preferred)
      } catch (_: Exception) {
      }
    }
    usbUacController.syncUnityLockForPlayback(desiredPlaying, usbExclusiveMode)
    updateMediaSessionVolumeRouting()
  }

  fun onUsbDeviceDetached() {
    handleBecomingNoisy("usb_detached")
    usbUacController.onUsbDetached()
    dspEngine.setPreferredDevice(null)
    updateMediaSessionVolumeRouting()
  }

  private fun handleBecomingNoisy(reason: String) {
    mainHandler.post {
      if (nativePlaybackActive && desiredPlaying) {
        pauseNative(userInitiated = true)
      }
      // Always notify WebView too so WebAudio / <audio> sessions also pause immediately
      onMediaAction?.invoke("pause_noisy", null)
    }
  }

  fun getPlaybackSnapshotJson(): String {
    val track = currentTrack()
    val posSec = if (nativePlaybackActive) {
      if (usingDspEngine && (isPrepared || dspEngine.getCurrentPositionMs() > 0L)) {
        dspEngine.getCurrentPositionMs().coerceAtLeast(0L) / 1000.0
      } else if (!usingDspEngine && isPrepared) {
        try {
          (mediaPlayer?.currentPosition ?: pendingSeekMs).coerceAtLeast(0) / 1000.0
        } catch (_: Exception) {
          pendingSeekMs / 1000.0
        }
      } else {
        pendingSeekMs / 1000.0
      }
    } else {
      pendingSeekMs / 1000.0
    }
    val durSec = if (track != null) currentDurationMs(track) / 1000.0 else 0.0
    val telemetry = if (usingDspEngine && isPrepared) dspEngine.getStreamTelemetry() else null
    val rms = if (usingDspEngine && isPrepared) dspEngine.getStereoRms() else Pair(0.0, 0.0)
    val peak = if (usingDspEngine && isPrepared) dspEngine.getStereoPeak() else Pair(0.0, 0.0)
    return JSONObject()
      .put("nativeActive", nativePlaybackActive)
      .put("trackId", track?.id ?: JSONObject.NULL)
      .put("positionSec", posSec)
      .put("durationSec", durSec)
      .put("isPlaying", desiredPlaying && nativePlaybackActive)
      .put("sampleRateHz", telemetry?.sampleRateHz ?: JSONObject.NULL)
      .put("bitDepth", telemetry?.bitDepth ?: JSONObject.NULL)
      .put("bitrateKbps", telemetry?.bitrateKbps ?: JSONObject.NULL)
      .put("channels", telemetry?.channels ?: JSONObject.NULL)
      .put(
        "outputSampleRateHz",
        if (usingDspEngine && isPrepared) dspEngine.getOutputSampleRateHz().takeIf { it > 0 } ?: JSONObject.NULL else JSONObject.NULL
      )
      .put(
        "outputBitDepth",
        if (usingDspEngine && isPrepared) dspEngine.getOutputBitDepth().takeIf { it > 0 } ?: JSONObject.NULL else JSONObject.NULL
      )
      .put("bitPerfectMixerActive", usingDspEngine && isPrepared && dspEngine.isBitPerfectMixerActive())
      .put("mixerModeLabel", if (usingDspEngine && isPrepared) dspEngine.getMixerModeLabel() else JSONObject.NULL)
      .put("bufferCapacityMs", if (usingDspEngine && isPrepared) dspEngine.getBufferCapacityMs() else JSONObject.NULL)
      .put("underrunCount", if (usingDspEngine && isPrepared) dspEngine.getUnderrunCount() else 0)
      .put("rmsL", rms.first)
      .put("rmsR", rms.second)
      .put("peakL", peak.first)
      .put("peakR", peak.second)
      .toString()
  }

  fun getLiveAudioMeterJson(extraOffsetMs: Int = 0): String {
    if (!nativePlaybackActive || !usingDspEngine || !isPrepared || !desiredPlaying) {
      return "{\"active\":false,\"rmsL\":0,\"rmsR\":0,\"peakL\":0,\"peakR\":0,\"bass\":0,\"bassPeak\":0,\"vocal\":0,\"outputLatencyMs\":32}"
    }
    return dspEngine.getLiveAudioMeterJson(extraOffsetMs)
  }

  private fun currentTrack(): NativeTrack? = queue.getOrNull(currentIndex)

  private fun currentDurationMs(track: NativeTrack): Long {
    val rawDur = if (isPrepared) {
      if (usingDspEngine) {
        dspEngine.getDurationMs()
      } else {
        try {
          (mediaPlayer?.duration ?: 0).toLong()
        } catch (_: Exception) {
          0L
        }
      }
    } else {
      0L
    }
    return if (rawDur > 500L) rawDur else (track.durationSec * 1000.0).toLong().coerceAtLeast(1000L)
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

  private fun parseMergedDspConfig(fullDspJson: String): VesperPcmDspEngine.DspConfig {
    return try {
      val obj = if (fullDspJson.isNotBlank()) JSONObject(fullDspJson) else JSONObject()
      if (obj.has("usbExclusiveMode")) {
        usbExclusiveMode = obj.optBoolean("usbExclusiveMode", usbExclusiveMode)
      }
      if (obj.has("gaplessPlayback")) {
        gaplessPlayback = obj.optBoolean("gaplessPlayback", gaplessPlayback)
      }
      if (obj.has("crossfadeSec")) {
        crossfadeSec = obj.optDouble("crossfadeSec", crossfadeSec).coerceIn(0.0, 12.0)
      }
      if (obj.has("otherAppAudioMode")) {
        val modeVal = obj.optString("otherAppAudioMode", otherAppAudioMode)
        if (modeVal == "pause" || modeVal == "duck" || modeVal == "ignore") {
          otherAppAudioMode = modeVal
          ignoreAudioFocus = modeVal == "ignore"
        }
      } else if (obj.has("ignoreAudioFocus")) {
        ignoreAudioFocus = obj.optBoolean("ignoreAudioFocus", ignoreAudioFocus)
        otherAppAudioMode = if (ignoreAudioFocus) "ignore" else "pause"
      }
      val parsed = VesperPcmDspEngine.parseDspConfig(obj)
      val hasAnyBandGain = obj.has("bandGains")
      parsed.copy(
        pureMode = if (obj.has("pureMode")) parsed.pureMode else pureMode,
        speed = if (obj.has("speed")) parsed.speed else playbackSpeed,
        bandGains = if (hasAnyBandGain) parsed.bandGains else bandGainsDb.copyOf(),
        gaplessPlayback = gaplessPlayback,
        ignoreAudioFocus = ignoreAudioFocus,
        otherAppAudioMode = otherAppAudioMode
      )
    } catch (_: Exception) {
      VesperPcmDspEngine.DspConfig(
        pureMode = pureMode,
        speed = playbackSpeed,
        bandGains = bandGainsDb.copyOf(),
        gaplessPlayback = gaplessPlayback,
        ignoreAudioFocus = ignoreAudioFocus,
        otherAppAudioMode = otherAppAudioMode
      )
    }
  }

  private fun prepareAndStartCurrentTrack(preserveAudioTrack: Boolean = false): Boolean {
    val track = currentTrack() ?: return false
    isPrepared = false
    usingDspEngine = true
    if (!preserveAudioTrack) {
      dspEngine.release()
    }
    releaseMediaPlayerFallback()

    if (desiredPlaying) {
      requestAudioFocus()
      acquireWakeLock()
      mediaSession.isActive = true
    } else {
      releaseWakeLock()
    }

    val resolvedUri = resolvePlaybackUri(track.uri)
    val preferredOut = usbUacController.findPreferredUsbOutputDeviceInfo()
    val startAtMs = pendingSeekMs.toLong().coerceAtLeast(0L)

    usbUacController.syncUnityLockForPlayback(desiredPlaying, usbExclusiveMode)
    updateMediaSessionVolumeRouting()
    publishTrackMetadataQuick(track)

    dspEngine.start(
      uri = resolvedUri,
      startAtMs = startAtMs,
      playOnPrepare = desiredPlaying,
      initialDsp = currentDspConfig,
      outputDevice = preferredOut,
      preserveAudioTrack = preserveAudioTrack,
      onPrepared = {
        mainHandler.post {
          if (!nativePlaybackActive || !usingDspEngine) return@post
          isPrepared = true
          if (desiredPlaying) {
            pendingSeekMs = 0
            startPositionLoop()
          }
          publishCurrentNativeState(notifyUi = true)
        }
      },
      onCompletion = {
        mainHandler.post {
          if (nativePlaybackActive && usingDspEngine) {
            handleNativeTrackCompletion()
          }
        }
      },
      onError = {
        mainHandler.post {
          if (nativePlaybackActive && usingDspEngine) {
            prepareWithMediaPlayerFallback()
          }
        }
      }
    )
    return true
  }

  private fun prepareWithMediaPlayerFallback(): Boolean {
    val track = currentTrack() ?: return false
    usingDspEngine = false
    isPrepared = false
    dspEngine.release()
    releaseMediaPlayerFallback()

    val mp = MediaPlayer()
    mediaPlayer = mp
    mp.setAudioAttributes(
      AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
        .build()
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        mp.setPreferredDevice(usbUacController.findPreferredUsbOutputDeviceInfo())
      } catch (_: Exception) {
      }
    }

    return try {
      val resolvedUri = resolvePlaybackUri(track.uri)
      mp.setDataSource(applicationContext, resolvedUri)
      mp.setOnPreparedListener { preparedMp ->
        isPrepared = true
        if (pendingSeekMs > 0) {
          val maxMs = (preparedMp.duration - 250).coerceAtLeast(0)
          preparedMp.seekTo(pendingSeekMs.coerceIn(0, maxMs))
        }
        pendingSeekMs = 0
        if (desiredPlaying) {
          preparedMp.start()
          applyMediaPlayerParamsAndEq(preparedMp)
          startPositionLoop()
        } else {
          openAudioEffectSession(preparedMp.audioSessionId)
          syncSystemEqualizerForSession(preparedMp.audioSessionId)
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
        abandonAudioFocusCompat()
        mediaSession.isActive = false
        publishCurrentNativeState(notifyUi = true)
        true
      }
      mp.prepareAsync()
      true
    } catch (_: Exception) {
      releaseMediaPlayerFallback()
      releaseWakeLock()
      false
    }
  }

  private fun toggleNative() {
    if (desiredPlaying) pauseNative(userInitiated = true) else resumeNative()
  }

  private fun resumeNative() {
    val track = currentTrack() ?: return
    duckedByFocus = false
    dspEngine.setSleepFadeFactor(1.0)
    dspEngine.setDuckGainFactor(1.0)
    try {
      mediaPlayer?.setVolume(1f, 1f)
    } catch (_: Exception) {
    }
    desiredPlaying = true
    userPausedExplicitly = false
    pausedByTransientFocus = false
    requestAudioFocus()
    acquireWakeLock()
    mediaSession.isActive = true
    usbUacController.syncUnityLockForPlayback(true, usbExclusiveMode)
    updateMediaSessionVolumeRouting()

    if (usingDspEngine) {
      if (dspEngine.isPrepared()) {
        dspEngine.resume()
        startPositionLoop()
        publishCurrentNativeState(notifyUi = true)
      } else {
        prepareAndStartCurrentTrack()
      }
      return
    }

    val mp = mediaPlayer
    if (mp != null && isPrepared) {
      try {
        if (!mp.isPlaying) {
          mp.start()
        }
        applyMediaPlayerParamsAndEq(mp)
        startPositionLoop()
        publishCurrentNativeState(notifyUi = true)
      } catch (_: Exception) {
        prepareWithMediaPlayerFallback()
      }
    } else if (mp == null) {
      prepareWithMediaPlayerFallback()
    } else {
      publishTrackMetadataQuick(track)
    }
  }

  private fun pauseNative(userInitiated: Boolean) {
    // Capture live playback position BEFORE stopping loop or pausing underlying engine
    val capturedMs = if (isPrepared) {
      if (usingDspEngine) {
        dspEngine.getCurrentPositionMs().coerceAtLeast(0L).toInt()
      } else {
        try {
          (mediaPlayer?.currentPosition ?: pendingSeekMs).coerceAtLeast(0)
        } catch (_: Exception) {
          pendingSeekMs
        }
      }
    } else {
      pendingSeekMs
    }
    pendingSeekMs = capturedMs

    desiredPlaying = false
    if (userInitiated) {
      userPausedExplicitly = true
      pausedByTransientFocus = false
    }
    mainHandler.removeCallbacks(positionSyncRunnable)

    if (usingDspEngine) {
      if (dspEngine.isDirectUsbActive()) {
        // Hand the USB DAC back to Android kernel snd_usb_audio immediately so other apps play audio normally.
        // resumeNative() sees !dspEngine.isPrepared() and seamlessly re-acquires Direct USB at pendingSeekMs.
        dspEngine.releaseDirectUsbForPause()
        isPrepared = false
      } else {
        dspEngine.pause()
      }
    } else {
      val mp = mediaPlayer
      if (mp != null && isPrepared) {
        try {
          if (mp.isPlaying) mp.pause()
        } catch (_: Exception) {
        }
      }
    }

    usbUacController.syncUnityLockForPlayback(false, usbExclusiveMode)
    if (userInitiated) {
      abandonAudioFocusCompat()
    }
    // Keep mediaSession active while a native track is loaded/paused so lockscreen/notification Play/Pause
    // stays bound cleanly, while detaching foreground priority so paused state never behaves like active playback.
    mediaSession.isActive = nativePlaybackActive && currentTrack() != null
    if (isForegroundStarted && userInitiated) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_DETACH)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(false)
      }
      isForegroundStarted = false
    }
    updateMediaSessionVolumeRouting()
    if (userInitiated) {
      releaseWakeLock()
    }
    publishCurrentNativeState(notifyUi = true, forceStateSync = true)
  }

  private fun seekNativeMs(targetMs: Int) {
    val track = currentTrack() ?: return
    val durMs = currentDurationMs(track).toInt().coerceAtLeast(1000)
    val clamped = targetMs.coerceIn(0, (durMs - 150).coerceAtLeast(0))
    pendingSeekMs = clamped

    if (usingDspEngine) {
      if (dspEngine.isPrepared()) {
        dspEngine.seekTo(clamped.toLong())
        if (desiredPlaying) {
          dspEngine.resume()
        }
      }
      publishCurrentNativeState(notifyUi = true, forceStateSync = true)
      return
    }

    val mp = mediaPlayer
    if (mp != null && isPrepared) {
      try {
        mp.seekTo(clamped)
        if (desiredPlaying && !mp.isPlaying) {
          mp.start()
        }
      } catch (_: Exception) {
      }
    }
    publishCurrentNativeState(notifyUi = true, forceStateSync = true)
  }

  private fun skipNextNative(fromUser: Boolean) {
    if (queue.isEmpty()) return
    if (!fromUser && repeatMode == "one") {
      seekNativeMs(0)
      if (!desiredPlaying) resumeNative()
      return
    }
    if (!fromUser && repeatMode == "once") {
      pauseNative(userInitiated = true)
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
      pauseNative(userInitiated = true)
      seekNativeMs(0)
      return
    }
    pendingSeekMs = 0
    desiredPlaying = true
    userPausedExplicitly = false
    pausedByTransientFocus = false
    val activeCrossfadeSec = if (pureMode || currentDspConfig.pureMode) 0.0 else crossfadeSec
    if (!fromUser && activeCrossfadeSec > 0.5) {
      val fadeInWindowMs = (activeCrossfadeSec * 650.0).toLong().coerceIn(600L, 3500L)
      crossfadeFadeInUntilMs = System.currentTimeMillis() + fadeInWindowMs
      applyCombinedVolumeMultiplier(0.28)
    } else {
      crossfadeFadeInUntilMs = 0L
      applyCombinedVolumeMultiplier(1.0)
    }
    prepareAndStartCurrentTrack(preserveAudioTrack = !fromUser && (gaplessPlayback || activeCrossfadeSec > 0.5))
  }

  private fun skipPrevNative() {
    if (queue.isEmpty()) return
    val posMs = if (isPrepared) {
      if (usingDspEngine) {
        dspEngine.getCurrentPositionMs().toInt()
      } else {
        try {
          mediaPlayer?.currentPosition ?: 0
        } catch (_: Exception) {
          0
        }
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
    userPausedExplicitly = false
    pausedByTransientFocus = false
    prepareAndStartCurrentTrack()
  }

  private fun handleNativeTrackCompletion() {
    skipNextNative(fromUser = false)
  }

  private fun applyActiveDspAndParams() {
    if (usingDspEngine) {
      dspEngine.updateDsp(currentDspConfig)
      syncSystemEqualizerForSession(dspEngine.getAudioSessionId())
    } else {
      mediaPlayer?.let { applyMediaPlayerParamsAndEq(it) }
    }
  }

  fun getActiveAudioSessionId(): Int {
    if (usingDspEngine) {
      val id = dspEngine.getAudioSessionId()
      if (id != AudioManager.AUDIO_SESSION_ID_GENERATE && id != 0) return id
    }
    val mpId = try {
      mediaPlayer?.audioSessionId ?: AudioManager.AUDIO_SESSION_ID_GENERATE
    } catch (_: Exception) {
      AudioManager.AUDIO_SESSION_ID_GENERATE
    }
    if (mpId != AudioManager.AUDIO_SESSION_ID_GENERATE && mpId != 0) return mpId
    return if (activeEffectSessionId != AudioManager.AUDIO_SESSION_ID_GENERATE) activeEffectSessionId else 0
  }

  private fun openAudioEffectSession(sessionId: Int) {
    if (sessionId == AudioManager.AUDIO_SESSION_ID_GENERATE || sessionId == 0) return
    if (activeEffectSessionId == sessionId) return
    closeAudioEffectSession()
    activeEffectSessionId = sessionId
    try {
      sendBroadcast(
        Intent(AudioEffect.ACTION_OPEN_AUDIO_EFFECT_CONTROL_SESSION).apply {
          putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
          putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
          putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
        }
      )
    } catch (_: Exception) {
    }
  }

  private fun closeAudioEffectSession() {
    val prev = activeEffectSessionId
    if (prev == AudioManager.AUDIO_SESSION_ID_GENERATE || prev == 0) return
    activeEffectSessionId = AudioManager.AUDIO_SESSION_ID_GENERATE
    try {
      sendBroadcast(
        Intent(AudioEffect.ACTION_CLOSE_AUDIO_EFFECT_CONTROL_SESSION).apply {
          putExtra(AudioEffect.EXTRA_AUDIO_SESSION, prev)
          putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
        }
      )
    } catch (_: Exception) {
    }
  }

  private fun syncSystemEqualizerForSession(sessionId: Int) {
    if (sessionId == AudioManager.AUDIO_SESSION_ID_GENERATE || sessionId == 0) return
    val useSystemEq = !currentDspConfig.pureMode &&
      currentDspConfig.equalizerEngine == "system" &&
      currentDspConfig.eqEnabled

    if (!useSystemEq) {
      try {
        equalizer?.enabled = false
      } catch (_: Exception) {
      }
    } else {
      if (equalizer == null || equalizerSessionId != sessionId) {
        try {
          equalizer?.release()
        } catch (_: Exception) {
        }
        equalizer = null
        try {
          virtualizer?.release()
        } catch (_: Exception) {
        }
        virtualizer = null
        equalizerSessionId = sessionId
        try {
          equalizer = Equalizer(0, sessionId)
        } catch (_: Exception) {
        }
        try {
          virtualizer = Virtualizer(0, sessionId)
        } catch (_: Exception) {
        }
      }

      equalizer?.let { eq ->
        try {
          eq.enabled = true
          val numBands = eq.numberOfBands.toInt()
          if (numBands > 0) {
            val range = eq.bandLevelRange
            val minLevel = range[0].toInt()
            val maxLevel = range[1].toInt()
            val geqFreqs = doubleArrayOf(31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0)
            val isParametric = currentDspConfig.eqMode == "parametric" && currentDspConfig.parametricSpecs.isNotEmpty()

            val rawGainsDb = DoubleArray(numBands) { b ->
              val centerHz = (eq.getCenterFreq(b.toShort()) / 1000.0).coerceIn(20.0, 20000.0)
              val eqContribution = if (isParametric) {
                var sum = 0.0
                for (pb in currentDspConfig.parametricSpecs) {
                  val ratio = kotlin.math.abs(kotlin.math.ln(centerHz / pb.freqHz.coerceAtLeast(20.0)))
                  val width = 0.9 / pb.q.coerceIn(0.3, 12.0)
                  sum += when (pb.type) {
                    "lowshelf" -> if (centerHz <= pb.freqHz * 1.4) pb.gainDb else pb.gainDb * kotlin.math.exp(-ratio * 2.2)
                    "highshelf" -> if (centerHz >= pb.freqHz * 0.7) pb.gainDb else pb.gainDb * kotlin.math.exp(-ratio * 2.2)
                    else -> pb.gainDb * kotlin.math.exp(-(ratio * ratio) / (width * width).coerceAtLeast(0.08))
                  }
                }
                sum
              } else {
                interpolateBandGainHz(centerHz, geqFreqs, currentDspConfig.bandGains)
              }
              eqContribution +
                (if (currentDspConfig.bassBoostDb > 0.1 && centerHz <= 140.0) currentDspConfig.bassBoostDb * 0.65 else 0.0)
            }
            // Subtractive/unity-peak trim prevents Android HAL Equalizer from clipping on +6..+15 dB boosts
            val peakDb = rawGainsDb.maxOrNull() ?: 0.0
            val trimDb = if (peakDb > 0.0) peakDb else 0.0
            for (b in 0 until numBands) {
              val gainDb = rawGainsDb[b] - trimDb
              val millibels = (gainDb * 100.0).toInt().coerceIn(minLevel, maxLevel)
              eq.setBandLevel(b.toShort(), millibels.toShort())
            }
          }
        } catch (_: Exception) {
        }
      }
    }

    // Native Virtualizer follows spatial setting when System EQ mode is selected
    try {
      val virtActive = !currentDspConfig.pureMode &&
        currentDspConfig.equalizerEngine == "system" &&
        currentDspConfig.eqEnabled &&
        currentDspConfig.virtualizerPct > 5.0
      virtualizer?.let { virt ->
        virt.enabled = virtActive
        if (virtActive && virt.strengthSupported) {
          val strength = (currentDspConfig.virtualizerPct * 10.0).toInt().coerceIn(0, 1000).toShort()
          virt.setStrength(strength)
        }
      }
    } catch (_: Exception) {
    }
  }

  private fun interpolateBandGainHz(freqHz: Double, freqs: DoubleArray, gains: DoubleArray): Double {
    if (gains.isEmpty()) return 0.0
    if (freqHz <= freqs.first()) return gains.first()
    if (freqHz >= freqs.last()) return gains.last()
    val logF = kotlin.math.ln(freqHz)
    for (i in 0 until freqs.size - 1) {
      val f0 = freqs[i]
      val f1 = freqs[i + 1]
      if (freqHz in f0..f1) {
        val t = (logF - kotlin.math.ln(f0)) / (kotlin.math.ln(f1) - kotlin.math.ln(f0))
        val g0 = gains.getOrNull(i) ?: 0.0
        val g1 = gains.getOrNull(i + 1) ?: 0.0
        return g0 + (g1 - g0) * t
      }
    }
    return 0.0
  }

  private fun applyMediaPlayerParamsAndEq(mp: MediaPlayer) {
    if (!isPrepared) return
    val safeSpeed = sanitizePlaybackSpeed(playbackSpeed.toDouble(), 1.0f)
    val needsCustomSpeed = kotlin.math.abs(safeSpeed - 1.0f) > 0.005f
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && (needsCustomSpeed || mediaPlayerHasCustomParams)) {
      try {
        val currentParams = mp.playbackParams ?: PlaybackParams()
        currentParams.speed = safeSpeed
        currentParams.pitch = 1.0f
        mp.playbackParams = currentParams
        mediaPlayerHasCustomParams = needsCustomSpeed
      } catch (_: Exception) {
      }
    }
    openAudioEffectSession(mp.audioSessionId)
    syncSystemEqualizerForSession(mp.audioSessionId)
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

  private fun updateMediaSessionVolumeRouting() {
    // Always bind MediaSession to local STREAM_MUSIC so Android SystemUI displays the
    // normal Music volume slider (NEVER a Casting / Remote session slider) outside the app.
    // When Direct NDK USB Exclusive is active, AudioFlinger is bypassed at the kernel USB level,
    // so moving the external Music slider has zero effect on the USB DAC hardware output.
    mediaSession.setPlaybackToLocal(AudioManager.STREAM_MUSIC)
  }

  private fun startPositionLoop() {
    mainHandler.removeCallbacks(positionSyncRunnable)
    mainHandler.postDelayed(positionSyncRunnable, 200L)
  }

  private fun resolveSpecLine(fallbackSpec: String = ""): String {
    if (nativePlaybackActive && usingDspEngine && isPrepared) {
      val tel = dspEngine.getStreamTelemetry()
      val outRate = dspEngine.getOutputSampleRateHz()
      val outBits = dspEngine.getOutputBitDepth()
      if (tel != null && tel.sampleRateHz > 0) {
        val khzStr = if (outRate > 0) String.format("%.1f", outRate / 1000.0) else String.format("%.1f", tel.sampleRateHz / 1000.0)
        val bits = if (outBits > 0) outBits else tel.bitDepth
        val bpTag = if (dspEngine.isBitPerfectMixerActive()) " · Bit-Perfect" else ""
        return "${bits}-bit / ${khzStr} kHz$bpTag"
      }
    }
    return fallbackSpec.ifBlank { lastSpecLine }
  }

  private fun publishTrackMetadataQuick(track: NativeTrack) {
    val spec = resolveSpecLine(track.specLine)
    updateTrackArtAndNotify(
      trackId = track.id,
      title = track.title,
      artist = track.artist,
      album = track.album,
      artUrl = track.artUrl,
      durationMs = (track.durationSec * 1000.0).toLong().coerceAtLeast(1000L),
      positionMs = pendingSeekMs.toLong(),
      isPlaying = desiredPlaying,
      specLine = spec,
      forceStateSync = true
    )
    onNativeStateChanged?.invoke(getPlaybackSnapshotJson())
  }

  private fun publishCurrentNativeState(notifyUi: Boolean, forceStateSync: Boolean = true) {
    val track = currentTrack() ?: return
    val posMs = if (isPrepared) {
      if (usingDspEngine) {
        dspEngine.getCurrentPositionMs().coerceAtLeast(0L)
      } else {
        try {
          (mediaPlayer?.currentPosition ?: pendingSeekMs).toLong().coerceAtLeast(0L)
        } catch (_: Exception) {
          pendingSeekMs.toLong()
        }
      }
    } else {
      pendingSeekMs.toLong()
    }
    val durMs = currentDurationMs(track)
    val spec = resolveSpecLine(track.specLine)
    updateTrackArtAndNotify(
      trackId = track.id,
      title = track.title,
      artist = track.artist,
      album = track.album,
      artUrl = track.artUrl,
      durationMs = durMs,
      positionMs = posMs,
      isPlaying = desiredPlaying,
      specLine = spec,
      forceStateSync = forceStateSync
    )
    if (notifyUi) {
      onNativeStateChanged?.invoke(getPlaybackSnapshotJson())
    }
  }

  fun syncLiveOverlayFromWeb(payload: JSONObject) {
    val prevLyric = liveLyricLine
    val prevEnabled = liveLyricsEnabled
    val prevEqName = activeEqPresetName
    val prevPure = pureMode

    if (payload.has("liveLyricLine")) {
      liveLyricLine = payload.optString("liveLyricLine", "").trim()
    }
    if (payload.has("liveLyricsEnabled")) {
      liveLyricsEnabled = payload.optBoolean("liveLyricsEnabled", true)
    }
    if (payload.has("activeEqPresetName")) {
      activeEqPresetName = payload.optString("activeEqPresetName", activeEqPresetName)
    }
    if (payload.has("pureMode") && !nativePlaybackActive) {
      pureMode = payload.optBoolean("pureMode", pureMode)
    }

    val changed = prevLyric != liveLyricLine ||
      prevEnabled != liveLyricsEnabled ||
      prevEqName != activeEqPresetName ||
      prevPure != pureMode
    if (changed) {
      refreshLiveOverlayNotification()
    }
  }

  private fun refreshLiveOverlayNotification() {
    val trackId = lastTrackId ?: return
    val title = lastTitle ?: return
    val artist = lastArtist ?: ""
    val album = lastAlbum ?: ""
    val dur = lastNotifiedDurationMs.coerceAtLeast(1000L)
    publishMetadataAndNotification(
      trackId = trackId,
      title = title,
      artist = artist,
      album = album,
      durationMs = dur,
      isPlaying = if (nativePlaybackActive) desiredPlaying else (lastNotifiedPlaying ?: false),
      artwork = cachedBitmap,
      specLine = lastSpecLine
    )
  }

  fun updateFromWebPayload(payload: JSONObject) {
    VesperTilePrefs.updateFromJson(this, payload)
    if (payload.has("liveLyricLine")) {
      liveLyricLine = payload.optString("liveLyricLine", "").trim()
    }
    if (payload.has("liveLyricsEnabled")) {
      liveLyricsEnabled = payload.optBoolean("liveLyricsEnabled", true)
    }
    if (payload.has("activeEqPresetName")) {
      activeEqPresetName = payload.optString("activeEqPresetName", activeEqPresetName)
    }
    if (payload.has("pureMode") && !nativePlaybackActive) {
      pureMode = payload.optBoolean("pureMode", pureMode)
    }
    VesperTilePrefs.requestTilesRefresh(this)

    if (nativePlaybackActive) {
      refreshLiveOverlayNotification()
      return
    }
    val trackId = payload.optString("id", "")
    if (trackId.isEmpty() || payload.isNull("id")) {
      mediaSession.isActive = false
      stopForegroundCompat()
      return
    }
    val title = payload.optString("title", "Verspor Hi-Fi")
    val artist = payload.optString("artist", "Lossless Audio")
    val album = payload.optString("album", "")
    val artUrl = payload.optString("artUrl", "")
    val specLine = payload.optString("specLine", "")
    val durationMs = (payload.optDouble("durationSec", 0.0) * 1000.0).toLong().coerceAtLeast(1000L)
    val positionMs = (payload.optDouble("positionSec", 0.0) * 1000.0).toLong().coerceAtLeast(0L)
    val isPlaying = payload.optBoolean("isPlaying", false)
    mediaSession.isActive = isPlaying
    if (!isPlaying) {
      usbUacController.syncUnityLockForPlayback(false, usbExclusiveMode)
      abandonAudioFocusCompat()
      releaseWakeLock()
    } else {
      requestAudioFocus()
      acquireWakeLock()
      usbUacController.syncUnityLockForPlayback(true, usbExclusiveMode)
    }
    updateMediaSessionVolumeRouting()
    updateTrackArtAndNotify(
      trackId = trackId,
      title = title,
      artist = artist,
      album = album,
      artUrl = artUrl,
      durationMs = durationMs,
      positionMs = positionMs,
      isPlaying = isPlaying,
      specLine = specLine,
      forceStateSync = true
    )
  }

  private fun updateTrackArtAndNotify(
    trackId: String,
    title: String,
    artist: String,
    album: String,
    artUrl: String,
    durationMs: Long,
    positionMs: Long,
    isPlaying: Boolean,
    specLine: String = "",
    forceStateSync: Boolean = false
  ) {
    val trackChanged = trackId != lastTrackId || artUrl != lastArtUrl
    val playChanged = isPlaying != lastPlaybackStatePlaying
    val nowElapsed = SystemClock.elapsedRealtime()
    val shouldSyncMediaSessionState =
      forceStateSync || trackChanged || playChanged || (nowElapsed - lastPlaybackStateUpdateMs >= 950L)

    if (shouldSyncMediaSessionState) {
      val actions = PlaybackStateCompat.ACTION_PLAY or
        PlaybackStateCompat.ACTION_PAUSE or
        PlaybackStateCompat.ACTION_PLAY_PAUSE or
        PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
        PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
        PlaybackStateCompat.ACTION_SEEK_TO or
        PlaybackStateCompat.ACTION_STOP

      val speedFactor = if (isPlaying) sanitizePlaybackSpeed(playbackSpeed.toDouble(), 1.0f) else 0.0f
      val playbackState = PlaybackStateCompat.Builder()
        .setActions(actions)
        .setState(
          if (isPlaying) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED,
          positionMs,
          speedFactor,
          nowElapsed
        )
        .build()
      mediaSession.setPlaybackState(playbackState)
      lastPlaybackStateUpdateMs = nowElapsed
      lastPlaybackStatePlaying = isPlaying
    }

    lastTrackId = trackId
    lastArtUrl = artUrl
    if (specLine.isNotBlank()) {
      lastSpecLine = specLine
    }
    VesperWidgetUpdater.updateProgressOnly(this, positionMs, durationMs, isPlaying)

    if (trackChanged) {
      cachedBitmap = null
      publishMetadataAndNotification(
        trackId = trackId,
        title = title,
        artist = artist,
        album = album,
        durationMs = durationMs,
        isPlaying = isPlaying,
        artwork = null,
        specLine = specLine
      )
      if (artUrl.isNotEmpty()) {
        artExecutor.execute {
          val bmp = loadArtworkBitmap(artUrl)
          if (bmp != null) {
            mainHandler.post {
              if (lastTrackId == trackId) {
                cachedBitmap = bmp
                publishMetadataAndNotification(
                  trackId = trackId,
                  title = title,
                  artist = artist,
                  album = album,
                  durationMs = durationMs,
                  isPlaying = if (nativePlaybackActive) desiredPlaying else isPlaying,
                  artwork = bmp,
                  specLine = specLine
                )
              }
            }
          }
        }
      }
    } else {
      val subtitleNow = resolveNotificationSubtitle(artist, isPlaying)
      val eqLabelNow = resolveEqChipLabel()
      val subTextNow = resolveNotificationSubText(album, eqLabelNow)
      val metadataOrStateChanged =
        trackId != lastNotifiedTrackId ||
          title != lastNotifiedTitle ||
          artist != lastNotifiedArtist ||
          album != lastNotifiedAlbum ||
          durationMs != lastNotifiedDurationMs ||
          isPlaying != lastNotifiedPlaying ||
          subtitleNow != lastNotifiedSubtitle ||
          subTextNow != lastNotifiedSubText ||
          eqLabelNow != lastNotifiedEqLabel ||
          (isPlaying && !isForegroundStarted)
      if (metadataOrStateChanged) {
        publishMetadataAndNotification(
          trackId = trackId,
          title = title,
          artist = artist,
          album = album,
          durationMs = durationMs,
          isPlaying = isPlaying,
          artwork = cachedBitmap,
          specLine = specLine
        )
      }
    }
  }

  private fun resolveNotificationSubtitle(artist: String, isPlaying: Boolean): String {
    return if (isPlaying && liveLyricsEnabled && liveLyricLine.isNotBlank()) {
      "♪ $liveLyricLine"
    } else {
      artist
    }
  }

  private fun resolveEqChipLabel(): String {
    if (pureMode || currentDspConfig.pureMode) return "Pure"
    val cleaned = activeEqPresetName.ifBlank { "EQ" }
    return if (cleaned.length > 14) cleaned.take(13) + "…" else cleaned
  }

  private fun resolveNotificationSubText(album: String, eqLabel: String): String {
    return if (album.isNotBlank()) "$album · EQ: $eqLabel" else "EQ: $eqLabel"
  }

  private fun getFallbackBrandArtwork(): Bitmap? {
    fallbackBrandBitmap?.let { return it }
    return try {
      val bmp = BitmapFactory.decodeResource(resources, R.drawable.vesper_notification_fallback_art)
      if (bmp != null) {
        fallbackBrandBitmap = bmp
      }
      bmp
    } catch (_: Exception) {
      null
    }
  }

  private fun publishMetadataAndNotification(
    trackId: String,
    title: String,
    artist: String,
    album: String,
    durationMs: Long,
    isPlaying: Boolean,
    artwork: Bitmap?,
    specLine: String = lastSpecLine
  ) {
    lastTitle = title
    lastArtist = artist
    lastAlbum = album
    if (specLine.isNotBlank()) {
      lastSpecLine = specLine
    }
    val subtitleText = resolveNotificationSubtitle(artist, isPlaying)
    val eqLabel = resolveEqChipLabel()
    val subText = resolveNotificationSubText(album, eqLabel)
    val resolvedArtwork = artwork ?: getFallbackBrandArtwork()
    val metadataChanged =
      trackId != lastNotifiedTrackId ||
        title != lastNotifiedTitle ||
        artist != lastNotifiedArtist ||
        album != lastNotifiedAlbum ||
        subtitleText != lastNotifiedSubtitle ||
        durationMs != lastNotifiedDurationMs ||
        resolvedArtwork !== lastNotifiedArtwork

    if (metadataChanged) {
      val metaBuilder = MediaMetadataCompat.Builder()
        .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
        .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
        .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
        .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE, subtitleText)
        .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs)
      if (resolvedArtwork != null) {
        metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, resolvedArtwork)
        metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, resolvedArtwork)
      }
      mediaSession.setMetadata(metaBuilder.build())
    }

    val notification = buildMediaNotification(
      title = title,
      subtitleText = subtitleText,
      subText = subText,
      eqLabel = eqLabel,
      isPlaying = isPlaying,
      artwork = resolvedArtwork
    )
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

    lastNotifiedTrackId = trackId
    lastNotifiedTitle = title
    lastNotifiedArtist = artist
    lastNotifiedAlbum = album
    lastNotifiedDurationMs = durationMs
    lastNotifiedPlaying = isPlaying
    lastNotifiedArtwork = resolvedArtwork
    lastNotifiedSubtitle = subtitleText
    lastNotifiedSubText = subText
    lastNotifiedEqLabel = eqLabel

    VesperTilePrefs.updatePlayingState(this, title, artist, isPlaying)
    VesperTilePrefs.requestTilesRefresh(this)

    val widgetPosMs = if (nativePlaybackActive && isPrepared) {
      if (usingDspEngine) {
        dspEngine.getCurrentPositionMs().coerceAtLeast(0L)
      } else {
        try {
          (mediaPlayer?.currentPosition ?: 0).toLong().coerceAtLeast(0L)
        } catch (_: Exception) {
          0L
        }
      }
    } else {
      0L
    }
    VesperWidgetUpdater.updateFromPlayback(
      context = this,
      title = title,
      artist = artist,
      album = album,
      specLine = lastSpecLine,
      isPlaying = isPlaying,
      durationMs = durationMs,
      positionMs = widgetPosMs,
      artwork = artwork ?: resolvedArtwork
    )
  }

  private fun buildMediaNotification(
    title: String,
    subtitleText: String,
    subText: String,
    eqLabel: String,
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
    val cycleEqPi = serviceActionPi(ACTION_CYCLE_EQ_PRESET, 104)

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_notification_music)
      .setContentTitle(title)
      .setContentText(subtitleText)
      .setSubText(subText)
      .setLargeIcon(artwork)
      .setContentIntent(contentPi)
      .setOngoing(isPlaying)
      .setOnlyAlertOnce(true)
      .setSilent(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .addAction(android.R.drawable.ic_media_previous, "Previous", prevPi)
      .addAction(
        if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
        if (isPlaying) "Pause" else "Play",
        playPausePi
      )
      .addAction(android.R.drawable.ic_media_next, "Next", nextPi)
      .addAction(R.drawable.ic_qs_eq, "EQ: $eqLabel", cycleEqPi)
      .setStyle(
        MediaStyle()
          .setMediaSession(mediaSession.sessionToken)
          .setShowActionsInCompactView(0, 1, 2)
      )
      .build()
  }

  private fun serviceActionPi(action: String, reqCode: Int): PendingIntent {
    val intent = Intent(this, VesperMediaButtonReceiver::class.java).apply { this.action = action }
    return PendingIntent.getBroadcast(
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
        artUrl.contains("/vesper-track-art/") -> {
          val mediaId = artUrl.substringAfterLast("/vesper-track-art/").substringBefore('?').toLongOrNull() ?: return null
          val mediaUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId)
          val embedded = AudioTagWriter.extractEmbeddedCover(this, mediaUri)
          if (embedded != null) {
            BitmapFactory.decodeByteArray(embedded.first, 0, embedded.first.size)
          } else null
        }
        artUrl.contains("/vesper-art/") -> {
          val albumId = artUrl.substringAfterLast("/vesper-art/").substringBefore('?').toLongOrNull() ?: return null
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
    val wantsPauseWhenDucked = false
    val res = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (audioFocusRequest == null || audioFocusBuiltForPause != wantsPauseWhenDucked) {
        audioFocusRequest?.let { prev ->
          try {
            audioManager.abandonAudioFocusRequest(prev)
          } catch (_: Exception) {
          }
        }
        audioFocusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
          .setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
              .build()
          )
          .setWillPauseWhenDucked(false)
          .setAcceptsDelayedFocusGain(true)
          .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
          .build()
        audioFocusBuiltForPause = false
      }
      audioFocusRequest?.let { audioManager.requestAudioFocus(it) } ?: AudioManager.AUDIOFOCUS_REQUEST_FAILED
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(audioFocusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
    }
    audioFocusGranted = res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
  }

  private fun abandonAudioFocusCompat() {
    if (!audioFocusGranted) return
    audioFocusGranted = false
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(audioFocusListener)
    }
  }

  private fun acquireWakeLock() {
    try {
      val wl = wakeLock ?: return
      if (!wl.isHeld) {
        wl.acquire(6 * 60 * 60 * 1000L)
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

  private fun releaseMediaPlayerFallback() {
    try {
      equalizer?.release()
    } catch (_: Exception) {
    }
    equalizer = null
    try {
      virtualizer?.release()
    } catch (_: Exception) {
    }
    virtualizer = null
    try {
      mediaPlayer?.release()
    } catch (_: Exception) {
    }
    mediaPlayer = null
    isPrepared = false
    mediaPlayerHasCustomParams = false
  }

  private fun stopForegroundCompat() {
    lastNotifiedTrackId = null
    lastNotifiedPlaying = null
    lastPlaybackStatePlaying = null
    if (isForegroundStarted) {
      stopForeground(STOP_FOREGROUND_REMOVE)
      isForegroundStarted = false
    } else {
      notificationManager.cancel(NOTIFICATION_ID)
    }
    VesperWidgetUpdater.updateFromPlayback(
      context = this,
      title = lastTitle.orEmpty(),
      artist = lastArtist.orEmpty(),
      album = lastAlbum.orEmpty(),
      specLine = lastSpecLine,
      isPlaying = false,
      durationMs = lastNotifiedDurationMs.coerceAtLeast(0L),
      positionMs = 0L,
      artwork = cachedBitmap
    )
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
    @Volatile
    var activeInstance: VesperMediaService? = null
      private set

    const val CHANNEL_ID = "vesper_playback"
    const val NOTIFICATION_ID = 7001
    const val ACTION_PREV = "com.vesper.hifi.action.PREV"
    const val ACTION_PLAY_PAUSE = "com.vesper.hifi.action.PLAY_PAUSE"
    const val ACTION_NEXT = "com.vesper.hifi.action.NEXT"
    const val ACTION_STOP = "com.vesper.hifi.action.STOP"
    const val ACTION_CYCLE_EQ_PRESET = "com.vesper.hifi.action.CYCLE_EQ_PRESET"
  }
}

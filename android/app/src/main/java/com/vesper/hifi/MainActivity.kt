package com.vesper.hifi

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.KeyguardManager
import android.app.PendingIntent
import android.app.RecoverableSecurityException
import android.app.admin.DevicePolicyManager
import com.vesper.hifi.lock.VesperScreenLockAccessibilityService
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ComponentName
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.graphics.Color
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaScannerConnection
import android.media.audiofx.AudioEffect
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.util.Size
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import com.vesper.hifi.bridge.VesperAndroidBridge
import com.vesper.hifi.lock.VesperDeviceAdminReceiver
import com.vesper.hifi.media.AudioTagWriter
import com.vesper.hifi.media.VesperMediaService
import com.vesper.hifi.tile.VesperTilePrefs
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

  private data class PendingMediaWrite(
    val requestId: String,
    val mediaId: Long?,
    val mediaUri: Uri,
    val tempFile: File,
    val format: String,
    val embeddedArt: Boolean
  )

  private var rootContainer: FrameLayout? = null
  private lateinit var webView: WebView
  private lateinit var assetLoader: WebViewAssetLoader
  private var mediaService: VesperMediaService? = null
  private var serviceBound = false
  private var filePathCallback: ValueCallback<Array<Uri>>? = null
  @Volatile private var pendingMediaWrite: PendingMediaWrite? = null
  @Volatile private var pendingBatchPermissionReqId: String? = null
  @Volatile private var pocketGuardActive: Boolean = false
  private val pocketGuardLockHandler = Handler(Looper.getMainLooper())
  private var pendingLockRunnable: Runnable? = null
  @Volatile private var pendingWidgetAction: String? = null
  @Volatile private var pendingUsbAttachNotify: Boolean = false
  @Volatile private var webPageLoaded: Boolean = false
  private val nativeHttpExecutor = Executors.newFixedThreadPool(3)
  private val volumeKeyHandler = Handler(Looper.getMainLooper())
  private var pendingVolumeLongPressKeyCode: Int = 0
  private var volumeLongPressTriggered: Boolean = false
  private val volumeLongPressRunnable = Runnable {
    val svc = mediaService ?: return@Runnable
    val key = pendingVolumeLongPressKeyCode
    if (key == KeyEvent.KEYCODE_VOLUME_UP || key == KeyEvent.KEYCODE_VOLUME_DOWN) {
      volumeLongPressTriggered = true
      if (::webView.isInitialized) {
        webView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
      }
      if (key == KeyEvent.KEYCODE_VOLUME_UP) {
        svc.triggerSkipNextFromHardware()
      } else {
        svc.triggerSkipPrevFromHardware()
      }
    }
  }

  private val permissionLauncher =
    registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
      val audioPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Manifest.permission.READ_MEDIA_AUDIO
      } else {
        Manifest.permission.READ_EXTERNAL_STORAGE
      }
      val granted = grants[audioPerm] == true
      webView.post {
        webView.evaluateJavascript(
          "window.__vesperOnPermissionResult && window.__vesperOnPermissionResult($granted);",
          null
        )
      }
    }

  private val filePickerLauncher =
    registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
      val result = if (uris.isNullOrEmpty()) null else uris.toTypedArray()
      filePathCallback?.onReceiveValue(result)
      filePathCallback = null
    }

  private val singleFilePickerLauncher =
    registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
      val result = if (uri == null) null else arrayOf(uri)
      filePathCallback?.onReceiveValue(result)
      filePathCallback = null
    }

  private fun resolveFileChooserMimeTypes(acceptTypes: Array<String>?): Array<String> {
    val normalized = (acceptTypes ?: emptyArray())
      .flatMap { it.split(",") }
      .map { it.trim().lowercase() }
      .filter { it.isNotEmpty() }

    if (normalized.isEmpty()) {
      return arrayOf("*/*")
    }

    val wantsImage = normalized.any {
      it.startsWith("image/") || it == ".jpg" || it == ".jpeg" || it == ".png" || it == ".webp"
    }
    val wantsAudio = normalized.any {
      it.startsWith("audio/") ||
        it == ".flac" || it == ".mp3" || it == ".wav" || it == ".m4a" ||
        it == ".aac" || it == ".alac" || it == ".opus" || it == ".ogg" ||
        it == ".dsf" || it == ".dff" || it == ".aiff"
    }
    val wantsTextOrLyrics = normalized.any {
      it.startsWith("text/") ||
        it == ".lrc" || it == ".txt" || it == ".cue" || it == ".m3u" ||
        it == ".m3u8" || it == ".json" || it == "application/json" ||
        it == "application/octet-stream"
    }

    return when {
      wantsImage && !wantsAudio -> arrayOf("image/*")
      wantsTextOrLyrics && !wantsAudio -> arrayOf("text/plain", "text/*", "application/octet-stream", "*/*")
      wantsAudio -> arrayOf("audio/*", "*/*")
      else -> arrayOf("*/*")
    }
  }

  private val deviceAdminLauncher =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
      // Check actual admin state directly in case OEM settings returns a non-OK result code
      if (pocketGuardActive) {
        lockScreenNowViaPreferredMethod()
      }
    }

  private val mediaWriteLauncher =
    registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
      val pending = pendingMediaWrite ?: return@registerForActivityResult
      pendingMediaWrite = null
      if (result.resultCode == Activity.RESULT_OK) {
        nativeHttpExecutor.execute {
          finalizePendingMediaWrite(pending)
        }
      } else {
        try {
          pending.tempFile.delete()
        } catch (_: Exception) {
        }
        notifyEmbedTagsResult(
          pending.requestId,
          JSONObject()
            .put("ok", false)
            .put("error", "Write permission denied by user.")
            .toString()
        )
      }
    }

  private val batchMediaWriteLauncher =
    registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
      val reqId = pendingBatchPermissionReqId ?: return@registerForActivityResult
      pendingBatchPermissionReqId = null
      val granted = result.resultCode == Activity.RESULT_OK
      notifyBatchWritePermissionResult(reqId, granted)
    }

  private val usbReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      when (intent?.action) {
        UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
          val dev: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
          } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(UsbManager.EXTRA_DEVICE)
          }
          if (dev != null && isUsbAudioDevice(dev)) {
            val usbMgr = getSystemService(Context.USB_SERVICE) as UsbManager
            if (!usbMgr.hasPermission(dev)) {
              requestUsbPermission(dev)
            } else {
              mediaService?.onUsbAudioDevicesChanged()
            }
          }
          notifyUsbChanged()
        }
        ACTION_USB_PERMISSION -> {
          mediaService?.onUsbAudioDevicesChanged()
          notifyUsbChanged()
        }
        UsbManager.ACTION_USB_DEVICE_DETACHED -> {
          mediaService?.onUsbDeviceDetached()
          notifyUsbChanged()
        }
        else -> {
          notifyUsbChanged()
        }
      }
    }
  }

  private val volumeReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == "android.media.VOLUME_CHANGED_ACTION") {
        if (mediaService?.shouldInterceptHardwareVolumeKeys() != true) {
          notifyHardwareVolumeChanged()
        }
      }
    }
  }

  private val audioDeviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) {
      val hasUsb = addedDevices?.any {
        it.type == AudioDeviceInfo.TYPE_USB_DEVICE || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
      } == true
      if (hasUsb) {
        mediaService?.onUsbAudioDevicesChanged()
        notifyUsbChanged()
      }
    }

    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
      val hasUsb = removedDevices?.any {
        it.type == AudioDeviceInfo.TYPE_USB_DEVICE || it.type == AudioDeviceInfo.TYPE_USB_HEADSET
      } == true
      if (hasUsb) {
        mediaService?.onUsbAudioDevicesChanged()
        notifyUsbChanged()
      }
    }
  }

  private val serviceConnection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
      val binder = service as? VesperMediaService.LocalBinder ?: return
      mediaService = binder.getService().apply {
        onMediaAction = { action, seekSec ->
          webView.post {
            webView.evaluateJavascript(
              VesperAndroidBridge.dispatchMediaActionScript(action, seekSec),
              null
            )
          }
        }
        onNativeStateChanged = { snapshotJson ->
          webView.post {
            val quoted = JSONObject.quote(snapshotJson)
            webView.evaluateJavascript(
              "window.__vesperSyncNativePlaybackState && window.__vesperSyncNativePlaybackState($quoted);",
              null
            )
          }
        }
        onHardwareVolumeChanged = { step100, showHud ->
          notifyHardwareVolumeStep(step100, showHud)
        }
      }
      serviceBound = true
      mediaService?.setUiVisible(true)
      mediaService?.onUsbAudioDevicesChanged()
      if (pendingUsbAttachNotify) {
        pendingUsbAttachNotify = false
        notifyUsbChanged()
      }
      syncActiveServiceSnapshotToWeb()
    }

    override fun onServiceDisconnected(name: ComponentName?) {
      serviceBound = false
      mediaService = null
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    capturePendingWidgetAction(intent)
    handleUsbAttachedIntent(intent)
    window.setFlags(
      WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
      WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
    )
    WindowCompat.setDecorFitsSystemWindows(window, true)

    assetLoader = WebViewAssetLoader.Builder()
      .setDomain("appassets.androidplatform.net")
      .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
      .build()

    webView = WebView(this).apply {
      setLayerType(View.LAYER_TYPE_HARDWARE, null)
      overScrollMode = View.OVER_SCROLL_NEVER
      isVerticalScrollBarEnabled = false
      isHorizontalScrollBarEnabled = false
      isHapticFeedbackEnabled = true
      setBackgroundColor(Color.parseColor("#06070C"))
    }
    val container = FrameLayout(this).apply {
      setBackgroundColor(Color.parseColor("#06070C"))
      addView(
        webView,
        FrameLayout.LayoutParams(
          FrameLayout.LayoutParams.MATCH_PARENT,
          FrameLayout.LayoutParams.MATCH_PARENT
        )
      )
    }
    rootContainer = container
    setContentView(container)
    if (Build.VERSION.SDK_INT >= 35) {
      ViewCompat.setOnApplyWindowInsetsListener(container) { view, windowInsets ->
        val insets = windowInsets.getInsets(
          WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
        )
        view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
        WindowInsetsCompat.CONSUMED
      }
    }
    syncNativeSystemBars("#06070C", false)

    webView.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      databaseEnabled = true
      mediaPlaybackRequiresUserGesture = false
      allowFileAccess = false
      allowContentAccess = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      setSupportZoom(false)
      builtInZoomControls = false
      displayZoomControls = false
      textZoom = 100
      useWideViewPort = true
      loadWithOverviewMode = true
      @Suppress("DEPRECATION")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        forceDark = WebSettings.FORCE_DARK_OFF
      }
      if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
        WebSettingsCompat.setAlgorithmicDarkeningAllowed(this, false)
      }
    }

    val bridge = VesperAndroidBridge(
      context = this,
      onRequestPermission = { runOnUiThread { requestStorageAndNotificationPermissions() } },
      onUpdateMediaNotification = { payload ->
        runOnUiThread {
          if (payload.optBoolean("isPlaying", false)) {
            startForegroundMediaServiceCompat()
          }
          mediaService?.updateFromWebPayload(payload)
        }
      },
      onPlayNativeQueueFull = { queueJson, startIndex, startSec, speed, pureMode, bandGainsJson, repeatMode, shuffle, fullDspJson ->
        startForegroundMediaServiceCompat()
        val result = BooleanArray(1)
        val latch = java.util.concurrent.CountDownLatch(1)
        runOnUiThread {
          try {
            result[0] = mediaService?.startNativeQueue(
              queueJson,
              startIndex,
              startSec,
              speed,
              pureMode,
              bandGainsJson,
              repeatMode,
              shuffle,
              fullDspJson
            ) ?: false
          } finally {
            latch.countDown()
          }
        }
        try {
          latch.await(1500, java.util.concurrent.TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
        }
        result[0]
      },
      onControlNativePlayback = { action, value, extraJson ->
        val result = BooleanArray(1)
        val latch = java.util.concurrent.CountDownLatch(1)
        runOnUiThread {
          try {
            result[0] = mediaService?.controlNativePlayback(action, value, extraJson) ?: false
          } finally {
            latch.countDown()
          }
        }
        try {
          latch.await(1000, java.util.concurrent.TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
        }
        result[0]
      },
      onGetNativeSnapshot = {
        mediaService?.getPlaybackSnapshotJson() ?: "{}"
      },
      onGetLiveAudioMeter = { offsetMs ->
        mediaService?.getLiveAudioMeterJson(offsetMs)
          ?: "{\"active\":false,\"rmsL\":0,\"rmsR\":0,\"peakL\":0,\"peakR\":0,\"bass\":0,\"bassPeak\":0,\"vocal\":0,\"outputLatencyMs\":32}"
      },
      onRequestUsbPermission = { usbDevice ->
        runOnUiThread {
          requestUsbPermission(usbDevice)
        }
      },
      onDownloadAndInstallApk = { apkUrl, versionName ->
        startApkUpdateDownload(apkUrl, versionName)
      },
      onSetHardwareVolume = { step100, vendorId, productId, exclusive ->
        mediaService?.setHardwareVolumeFromNative(step100, vendorId, productId, exclusive, showHud = false)
          ?: step100.coerceIn(0, 100)
      },
      onGetHardwareVolume = {
        mediaService?.getHardwareVolumeStep() ?: readSystemStreamStep()
      },
      onGetUsbHardwareStatus = {
        mediaService?.getUsbHardwareStatusJson() ?: "{}"
      },
      onSetVolumeInterceptEnabled = { enabled ->
        runOnUiThread {
          mediaService?.setVolumeInterceptEnabled(enabled)
        }
      },
      onOpenSystemAudioEffects = {
        openSystemAudioEffectsPanel()
      },
      onGetSystemAudioEffectsInfo = {
        getSystemAudioEffectsInfoJson()
      },
      onSavePosterImage = { base64Png, fileName ->
        savePosterImageToGallery(base64Png, fileName)
      },
      onSharePosterImage = { base64Png, fileName, title, text ->
        sharePosterImageSheet(base64Png, fileName, title, text)
      },
      onSetVolumeLongPressSkipEnabled = { enabled ->
        runOnUiThread {
          mediaService?.setVolumeLongPressSkipEnabled(enabled)
        }
      },
      onSaveLocalBackupFile = { jsonContent, fileName ->
        saveLocalBackupFileToPhone(jsonContent, fileName)
      },
      onSaveAudioClipFile = { base64Wav, fileName, asRingtone ->
        saveAudioClipFileToPhone(base64Wav, fileName, asRingtone)
      },
      onOpenSoundSettings = {
        openSystemSoundSettings()
      },
      onSyncSystemBars = { bgHex, isLight ->
        runOnUiThread {
          syncNativeSystemBars(bgHex, isLight)
        }
      },
      onFetchHttpsGetAsync = { requestId, rawUrl ->
        fetchNativeHttpsGetAsync(requestId, rawUrl)
      },
      onSaveTextDownloadFile = { content, fileName, subFolder, mimeType ->
        saveTextDownloadFileToPhone(content, fileName, subFolder, mimeType)
      },
      onShareTextFile = { content, fileName, title, mimeType ->
        shareTextFileSheet(content, fileName, title, mimeType)
      },
      onEngagePocketGuardLock = {
        engagePocketGuardLock()
      },
      onReleasePocketGuardLock = {
        releasePocketGuardLock()
      },
      onGetPocketGuardLockStatus = {
        getPocketGuardLockStatusJson()
      },
      onOpenFingerprintLockSettings = {
        openFingerprintLockSettings()
      },
      onLockScreenNowOnly = {
        sleepScreenWithGuardPrepared()
      },
      onIsIgnoringBatteryOptimizations = {
        isIgnoringBatteryOptimizations()
      },
      onRequestIgnoreBatteryOptimizations = {
        requestIgnoreBatteryOptimizations()
      },
      onEmbedMetadataInAudioFileAsync = { requestId, trackIdOrUri, payloadJson ->
        embedMetadataInAudioFileAsync(requestId, trackIdOrUri, payloadJson)
      },
      onRequestBatchMediaWriteAsync = { requestId, trackIdsJson ->
        requestBatchMediaWriteAsync(requestId, trackIdsJson)
      },
      onSyncTileState = { payload ->
        runOnUiThread {
          VesperTilePrefs.updateFromJson(this, payload)
          VesperTilePrefs.requestTilesRefresh(this)
          mediaService?.syncLiveOverlayFromWeb(payload)
        }
      }
    )
    webView.addJavascriptInterface(bridge, "VesperAndroidBridge")

    webView.webChromeClient = object : WebChromeClient() {
      override fun onShowFileChooser(
        view: WebView?,
        callback: ValueCallback<Array<Uri>>?,
        params: FileChooserParams?
      ): Boolean {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = callback
        val mimeTypes = resolveFileChooserMimeTypes(params?.acceptTypes)
        val allowMultiple = params?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
        return try {
          if (allowMultiple) {
            filePickerLauncher.launch(mimeTypes)
          } else {
            singleFilePickerLauncher.launch(mimeTypes)
          }
          true
        } catch (_: Throwable) {
          filePathCallback?.onReceiveValue(null)
          filePathCallback = null
          false
        }
      }
    }

    webView.webViewClient = object : WebViewClient() {
      override fun onPageFinished(view: WebView?, url: String?) {
        super.onPageFinished(view, url)
        webPageLoaded = true
        syncActiveServiceSnapshotToWeb()
        notifyHardwareVolumeChanged()
        flushPendingWidgetAction()
      }

      override fun shouldInterceptRequest(
        view: WebView?,
        request: WebResourceRequest
      ): WebResourceResponse? {
        val url = request.url
        val path = url.path ?: ""

        if (url.host == "appassets.androidplatform.net" && path.startsWith("/vesper-media/")) {
          val id = path.removePrefix("/vesper-media/").toLongOrNull()
          if (id != null) {
            return serveMediaContent(id, request.requestHeaders["Range"])
          }
        }

        if (url.host == "appassets.androidplatform.net" && path.startsWith("/vesper-art/")) {
          val albumId = path.removePrefix("/vesper-art/").toLongOrNull()
          if (albumId != null) {
            return serveAlbumArt(albumId)
          }
        }

        if (url.host == "appassets.androidplatform.net" && path.startsWith("/vesper-track-art/")) {
          val mediaId = path.removePrefix("/vesper-track-art/").toLongOrNull()
          if (mediaId != null) {
            return serveTrackArt(mediaId)
          }
        }

        return assetLoader.shouldInterceptRequest(url)
      }

      override fun onRenderProcessGone(
        view: WebView?,
        detail: android.webkit.RenderProcessGoneDetail?
      ): Boolean {
        // Recover gracefully if Android's low-memory killer recycles the Chromium renderer
        // while a heavy app is in the foreground (audio in VesperMediaService stays uninterrupted!).
        try {
          webPageLoaded = false
          view?.reload()
        } catch (_: Exception) {
        }
        return true
      }
    }

    // Start + Bind Foreground Media Service so audio survives app swipe/kill from Recents
    val serviceIntent = Intent(this, VesperMediaService::class.java)
    startService(serviceIntent)
    bindService(serviceIntent, serviceConnection, Context.BIND_AUTO_CREATE)

    // Register USB OTG DAC + hardware volume receivers (do NOT grab audio focus until user plays!)
    val audioMgr = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    audioMgr.registerAudioDeviceCallback(audioDeviceCallback, null)

    val usbFilter = IntentFilter().apply {
      addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
      addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
      addAction(ACTION_USB_PERMISSION)
    }
    val volFilter = IntentFilter("android.media.VOLUME_CHANGED_ACTION")

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(usbReceiver, usbFilter, Context.RECEIVER_EXPORTED)
      registerReceiver(volumeReceiver, volFilter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(usbReceiver, usbFilter)
      registerReceiver(volumeReceiver, volFilter)
    }

    // Handle Back button strictly inside SPA first; at root screen move task to back (NEVER finish/stop music!)
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        webView.evaluateJavascript("Boolean(window.__vesperHandleBack && window.__vesperHandleBack());") { result ->
          if (result != "true") {
            moveTaskToBack(true)
          }
        }
      }
    })

    webView.loadUrl("https://appassets.androidplatform.net/index.html")
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    capturePendingWidgetAction(intent)
    handleUsbAttachedIntent(intent)
    if (webPageLoaded) {
      flushPendingWidgetAction()
    }
  }

  private fun handleUsbAttachedIntent(incoming: Intent?) {
    if (incoming?.action != UsbManager.ACTION_USB_DEVICE_ATTACHED) return
    val dev: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      incoming.getParcelableExtra(UsbManager.EXTRA_DEVICE, UsbDevice::class.java)
    } else {
      @Suppress("DEPRECATION")
      incoming.getParcelableExtra(UsbManager.EXTRA_DEVICE)
    }
    if (dev != null && isUsbAudioDevice(dev)) {
      val usbMgr = getSystemService(Context.USB_SERVICE) as UsbManager
      if (!usbMgr.hasPermission(dev)) {
        // Rare OEM fallback: USB_DEVICE_ATTACHED usually grants permission automatically.
        requestUsbPermission(dev)
      }
    }
    val svc = mediaService
    if (svc != null) {
      svc.onUsbAudioDevicesChanged()
    } else {
      pendingUsbAttachNotify = true
    }
    if (webPageLoaded) {
      notifyUsbChanged()
    }
  }

  private fun capturePendingWidgetAction(incoming: Intent?) {
    val action = incoming?.getStringExtra("vesper_pending_widget_action") ?: return
    incoming.removeExtra("vesper_pending_widget_action")
    pendingWidgetAction = action
  }

  private fun flushPendingWidgetAction() {
    val action = pendingWidgetAction ?: return
    pendingWidgetAction = null
    val mapped = when (action) {
      VesperMediaService.ACTION_PLAY_PAUSE -> "toggle"
      VesperMediaService.ACTION_NEXT -> "next"
      VesperMediaService.ACTION_PREV -> "prev"
      VesperMediaService.ACTION_CYCLE_EQ_PRESET -> "cycle_eq"
      VesperMediaService.ACTION_STOP -> "pause"
      else -> null
    } ?: return
    webView.postDelayed({
      webView.evaluateJavascript(VesperAndroidBridge.dispatchMediaActionScript(mapped, null), null)
    }, 180L)
  }

  override fun onStart() {
    super.onStart()
    mediaService?.setUiVisible(true)
  }

  override fun onResume() {
    super.onResume()
    mediaService?.setUiVisible(true)
    if (pocketGuardActive && !canSleepScreenSafely()) {
      try {
        val lp = window.attributes
        if (lp.screenBrightness in 0f..0.05f) {
          lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
          window.attributes = lp
        }
      } catch (_: Exception) {
      }
    }
    syncActiveServiceSnapshotToWeb()
    notifyHardwareVolumeChanged()
  }

  override fun onStop() {
    mediaService?.setUiVisible(false)
    super.onStop()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.keyCode == KeyEvent.KEYCODE_VOLUME_UP || event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
      val svc = mediaService
      if (svc != null && svc.isVolumeLongPressSkipEnabled() && svc.isPlaybackActiveOrLoaded()) {
        if (event.action == KeyEvent.ACTION_DOWN) {
          if (event.repeatCount == 0) {
            pendingVolumeLongPressKeyCode = event.keyCode
            volumeLongPressTriggered = false
            volumeKeyHandler.removeCallbacks(volumeLongPressRunnable)
            volumeKeyHandler.postDelayed(volumeLongPressRunnable, 480L)
          }
          return true
        }
        if (event.action == KeyEvent.ACTION_UP) {
          volumeKeyHandler.removeCallbacks(volumeLongPressRunnable)
          if (volumeLongPressTriggered) {
            volumeLongPressTriggered = false
            pendingVolumeLongPressKeyCode = 0
            return true
          }
          pendingVolumeLongPressKeyCode = 0
          if (svc.shouldInterceptHardwareVolumeKeys()) {
            val delta = if (event.keyCode == KeyEvent.KEYCODE_VOLUME_UP) 2 else -2
            svc.stepHardwareVolume(delta, showHud = true)
          } else {
            val audioMgr = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val dir = if (event.keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
              AudioManager.ADJUST_RAISE
            } else {
              AudioManager.ADJUST_LOWER
            }
            audioMgr.adjustStreamVolume(AudioManager.STREAM_MUSIC, dir, AudioManager.FLAG_SHOW_UI)
            webView.postDelayed({ notifyHardwareVolumeChanged() }, 60L)
          }
          return true
        }
      }
      if (svc != null && svc.shouldInterceptHardwareVolumeKeys()) {
        if (event.action == KeyEvent.ACTION_DOWN) {
          val delta = if (event.keyCode == KeyEvent.KEYCODE_VOLUME_UP) 2 else -2
          svc.stepHardwareVolume(delta, showHud = true)
        }
        // Consume both ACTION_DOWN and ACTION_UP to suppress Android system volume UI completely
        return true
      }
      if (event.action == KeyEvent.ACTION_DOWN) {
        webView.postDelayed({ notifyHardwareVolumeChanged() }, 60L)
      }
    }
    return super.dispatchKeyEvent(event)
  }

  private fun isUsbAudioDevice(udev: UsbDevice): Boolean {
    return (0 until udev.interfaceCount).any { idx ->
      udev.getInterface(idx).interfaceClass == UsbConstants.USB_CLASS_AUDIO
    }
  }

  private fun requestUsbPermission(usbDevice: UsbDevice) {
    val usbMgr = getSystemService(Context.USB_SERVICE) as UsbManager
    val permIntent = Intent(ACTION_USB_PERMISSION).setPackage(packageName)
    val pi = PendingIntent.getBroadcast(
      this,
      901,
      permIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
    )
    usbMgr.requestPermission(usbDevice, pi)
  }

  private fun startForegroundMediaServiceCompat() {
    val serviceIntent = Intent(this, VesperMediaService::class.java)
    try {
      // MainActivity is visible here, so startService avoids ForegroundServiceDidNotStartInTimeException
      // if startNativeQueue returns false; VesperMediaService promotes itself to foreground when playing.
      startService(serviceIntent)
    } catch (_: Exception) {
    }
  }

  private fun syncActiveServiceSnapshotToWeb() {
    val svc = mediaService ?: return
    val json = svc.getPlaybackSnapshotJson()
    webView.post {
      val quoted = JSONObject.quote(json)
      webView.evaluateJavascript(
        "window.__vesperSyncNativePlaybackState && window.__vesperSyncNativePlaybackState($quoted);",
        null
      )
    }
  }

  private fun requestStorageAndNotificationPermissions() {
    val perms = mutableListOf<String>()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      perms.add(Manifest.permission.READ_MEDIA_AUDIO)
      perms.add(Manifest.permission.POST_NOTIFICATIONS)
    } else {
      perms.add(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    permissionLauncher.launch(perms.toTypedArray())
  }

  private fun notifyUsbChanged() {
    webView.post {
      webView.evaluateJavascript(
        "window.__vesperOnUsbDacChanged && window.__vesperOnUsbDacChanged();",
        null
      )
    }
  }

  private fun readSystemStreamStep(): Int {
    val audioMgr = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val minVol = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      audioMgr.getStreamMinVolume(AudioManager.STREAM_MUSIC)
    } else {
      0
    }
    val maxVol = audioMgr.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
    val cur = audioMgr.getStreamVolume(AudioManager.STREAM_MUSIC)
    val span = (maxVol - minVol).coerceAtLeast(1)
    return (((cur - minVol).toDouble() / span.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
  }

  private fun notifyHardwareVolumeChanged() {
    val step100 = mediaService?.getHardwareVolumeStep() ?: readSystemStreamStep()
    notifyHardwareVolumeStep(step100, showHud = false)
  }

  private fun notifyHardwareVolumeStep(step100: Int, showHud: Boolean) {
    webView.post {
      webView.evaluateJavascript(
        "window.__vesperOnHardwareVolumeChanged && window.__vesperOnHardwareVolumeChanged($step100, $showHud);",
        null
      )
    }
  }

  private fun serveMediaContent(id: Long, rangeHeader: String?): WebResourceResponse? {
    val contentUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id)
    val mime = contentResolver.getType(contentUri) ?: "audio/flac"
    return try {
      val pfd = contentResolver.openFileDescriptor(contentUri, "r") ?: return null
      val totalSize = pfd.statSize
      if (rangeHeader != null && rangeHeader.startsWith("bytes=") && totalSize > 0) {
        val spec = rangeHeader.removePrefix("bytes=").split("-", limit = 2)
        val start = spec.getOrNull(0)?.toLongOrNull()?.coerceAtLeast(0L) ?: 0L
        val end = spec.getOrNull(1)?.toLongOrNull()?.coerceAtMost(totalSize - 1) ?: (totalSize - 1)
        val length = (end - start + 1).coerceAtLeast(0L)
        val rawFis = object : FileInputStream(pfd.fileDescriptor) {
          private var remaining = length
          override fun read(): Int {
            if (remaining <= 0) return -1
            val b = super.read()
            if (b >= 0) remaining--
            return b
          }
          override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (remaining <= 0) return -1
            val toRead = minOf(len.toLong(), remaining).toInt()
            val n = super.read(b, off, toRead)
            if (n > 0) remaining -= n
            return n
          }
          override fun close() {
            try { super.close() } finally { pfd.close() }
          }
        }
        var skipped = 0L
        while (skipped < start) {
          val n = rawFis.skip(start - skipped)
          if (n <= 0) break
          skipped += n
        }
        val headers = mapOf(
          "Accept-Ranges" to "bytes",
          "Content-Range" to "bytes $start-$end/$totalSize",
          "Content-Length" to length.toString(),
          "Access-Control-Allow-Origin" to "*"
        )
        WebResourceResponse(mime, null, 206, "Partial Content", headers, rawFis)
      } else {
        val stream: InputStream = object : FileInputStream(pfd.fileDescriptor) {
          override fun close() {
            try { super.close() } finally { pfd.close() }
          }
        }
        val headers = mapOf(
          "Accept-Ranges" to "bytes",
          "Access-Control-Allow-Origin" to "*"
        )
        WebResourceResponse(mime, null, 200, "OK", headers, stream)
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun serveAlbumArt(albumId: Long): WebResourceResponse? {
    return try {
      val headers = mapOf("Access-Control-Allow-Origin" to "*")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val albumUri = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId)
        val bmp = contentResolver.loadThumbnail(albumUri, Size(512, 512), null)
        val jpegBytes = try {
          val baos = ByteArrayOutputStream()
          bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, baos)
          baos.toByteArray()
        } finally {
          if (!bmp.isRecycled) bmp.recycle()
        }
        WebResourceResponse("image/jpeg", null, 200, "OK", headers, ByteArrayInputStream(jpegBytes))
      } else {
        val legacyUri = Uri.parse("content://media/external/audio/albumart/$albumId")
        val stream = contentResolver.openInputStream(legacyUri) ?: return null
        WebResourceResponse("image/jpeg", null, 200, "OK", headers, stream)
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun serveTrackArt(mediaId: Long): WebResourceResponse? {
    return try {
      val headers = mapOf(
        "Access-Control-Allow-Origin" to "*",
        "Cache-Control" to "no-store"
      )
      val mediaUri = ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId)
      val embedded = AudioTagWriter.extractEmbeddedCover(this, mediaUri)
      if (embedded != null) {
        return WebResourceResponse(
          embedded.second,
          null,
          200,
          "OK",
          headers,
          ByteArrayInputStream(embedded.first)
        )
      }
      var albumId: Long? = null
      contentResolver.query(mediaUri, arrayOf(MediaStore.Audio.Media.ALBUM_ID), null, null, null)?.use { c ->
        if (c.moveToFirst()) albumId = c.getLong(0)
      }
      albumId?.let { serveAlbumArt(it) }
    } catch (_: Exception) {
      null
    }
  }

  private fun startApkUpdateDownload(apkUrl: String, versionName: String): Boolean {
    val cleanUrl = apkUrl.trim()
    if (!cleanUrl.startsWith("https://")) {
      notifyApkUpdateProgress(0, "error", "Update URL must start with https://")
      return false
    }
    return try {
      val parsed = Uri.parse(cleanUrl)
      val host = parsed.host
      if (host.isNullOrBlank()) {
        notifyApkUpdateProgress(0, "error", "Invalid update link.")
        return false
      }
      // Open update link safely in the system browser instead of requesting REQUEST_INSTALL_PACKAGES
      val viewIntent = Intent(Intent.ACTION_VIEW, parsed).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      startActivity(viewIntent)
      notifyApkUpdateProgress(100, "installing", "Opening v$versionName download link in your browser...")
      true
    } catch (e: Exception) {
      notifyApkUpdateProgress(0, "error", e.message ?: "Unable to open update link.")
      false
    }
  }

  private fun notifyApkUpdateProgress(percent: Int, phase: String, message: String) {
    webView.post {
      val qPhase = JSONObject.quote(phase)
      val qMsg = JSONObject.quote(message)
      webView.evaluateJavascript(
        "window.__vesperOnApkUpdateProgress && window.__vesperOnApkUpdateProgress($percent, $qPhase, $qMsg);",
        null
      )
    }
  }

  override fun onDestroy() {
    volumeKeyHandler.removeCallbacksAndMessages(null)
    cancelPendingPocketGuardLock()
    try {
      filePathCallback?.onReceiveValue(null)
    } catch (_: Exception) {
    }
    filePathCallback = null
    try {
      unregisterReceiver(usbReceiver)
    } catch (_: Exception) {
    }
    try {
      unregisterReceiver(volumeReceiver)
    } catch (_: Exception) {
    }
    try {
      val audioMgr = getSystemService(Context.AUDIO_SERVICE) as AudioManager
      audioMgr.unregisterAudioDeviceCallback(audioDeviceCallback)
    } catch (_: Exception) {
    }
    if (serviceBound) {
      try {
        unbindService(serviceConnection)
      } catch (_: Exception) {
      }
      serviceBound = false
    }
    nativeHttpExecutor.shutdownNow()
    super.onDestroy()
  }

  private data class SystemAudioEffectsMeta(
    val supported: Boolean,
    val panelTitle: String,
    val packageName: String,
    val isNativeEffectPanel: Boolean
  )

  private fun resolveActivityCompat(intent: Intent): android.content.pm.ResolveInfo? {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        packageManager.resolveActivity(
          intent,
          android.content.pm.PackageManager.ResolveInfoFlags.of(
            android.content.pm.PackageManager.MATCH_DEFAULT_ONLY.toLong()
          )
        )
      } else {
        @Suppress("DEPRECATION")
        packageManager.resolveActivity(intent, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY)
      }
    } catch (_: Exception) {
      null
    }
  }

  private val knownOemEqPackages = listOf(
    "com.vivo.audiofx",
    "com.iqoo.audiofx",
    "com.bbk.audiofx",
    "com.vivo.sound",
    "com.vivo.equalizer",
    "com.dolby.daxappUI",
    "com.sec.android.app.soundalive",
    "com.miui.misound",
    "com.oplus.audioeffect",
    "com.oplus.atlas",
    "com.oneplus.sound.tuner",
    "com.dts.dtsxultra",
    "com.android.musicfx",
    "com.google.android.musicfx"
  )

  private fun buildSystemEffectPanelIntent(sessionId: Int): Intent {
    return Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
      if (sessionId > 0) {
        putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
      } else {
        putExtra(AudioEffect.EXTRA_AUDIO_SESSION, 0)
      }
      putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
      putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
    }
  }

  private fun resolveExplicitOemEqIntent(): Pair<Intent, String>? {
    for (pkg in knownOemEqPackages) {
      val directed = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
        setPackage(pkg)
        putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
        putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
      }
      if (resolveActivityCompat(directed) != null) {
        return directed to pkg
      }
      val launch = try {
        packageManager.getLaunchIntentForPackage(pkg)
      } catch (_: Exception) {
        null
      }
      if (launch != null) {
        return launch to pkg
      }
    }
    return null
  }

  private fun friendlySystemEqTitle(pkg: String, rawLabel: String = ""): String {
    val pkgLower = pkg.lowercase()
    val labelLower = rawLabel.lowercase()
    val deviceBrand = "${Build.MANUFACTURER} ${Build.BRAND}".lowercase()
    return when {
      pkgLower.contains("vivo") ||
        pkgLower.contains("bbk") ||
        pkgLower.contains("iqoo") ||
        labelLower.contains("deepfield") ||
        deviceBrand.contains("vivo") ||
        deviceBrand.contains("iqoo") -> "DeepField Sound Effects"
      pkgLower.contains("dolby") ||
        pkgLower.contains("dax") ||
        labelLower.contains("dolby") -> "Dolby Atmos"
      pkgLower.contains("soundalive") ||
        pkgLower.contains("samsung") ||
        labelLower.contains("soundalive") -> "Samsung Sound Quality & Effects"
      pkgLower.contains("miui") ||
        pkgLower.contains("xiaomi") ||
        deviceBrand.contains("xiaomi") ||
        deviceBrand.contains("redmi") ||
        deviceBrand.contains("poco") -> "Xiaomi Sound Effects"
      pkgLower.contains("dirac") ||
        labelLower.contains("dirac") -> "Dirac Sound Effects"
      pkgLower.contains("oplus") ||
        pkgLower.contains("oppo") ||
        pkgLower.contains("realme") ||
        pkgLower.contains("oneplus") ||
        deviceBrand.contains("oppo") ||
        deviceBrand.contains("realme") ||
        deviceBrand.contains("oneplus") -> "OReality / Dirac Sound Effects"
      pkgLower.contains("dts") || labelLower.contains("dts") -> "DTS:X Ultra Audio"
      pkgLower.contains("audiofx") ||
        pkgLower.contains("cyanogen") ||
        pkgLower.contains("lineage") -> "AudioFX Equalizer"
      pkgLower.contains("musicfx") || labelLower.contains("musicfx") -> "MusicFX Sound Effects"
      rawLabel.isNotBlank() -> rawLabel
      else -> "Phone Sound Effects"
    }
  }

  private fun detectSystemAudioEffects(): SystemAudioEffectsMeta {
    val sessionId = mediaService?.getActiveAudioSessionId() ?: 0
    val effectIntent = buildSystemEffectPanelIntent(sessionId)
    val resolvedEffect = resolveActivityCompat(effectIntent)
    if (resolvedEffect != null) {
      val resolvedPkg = resolvedEffect.activityInfo?.packageName.orEmpty()
      val rawLabel = try {
        resolvedEffect.loadLabel(packageManager)?.toString()?.trim().orEmpty()
      } catch (_: Exception) {
        ""
      }
      return SystemAudioEffectsMeta(
        supported = true,
        panelTitle = friendlySystemEqTitle(resolvedPkg, rawLabel),
        packageName = resolvedPkg,
        isNativeEffectPanel = true
      )
    }

    val oemPair = resolveExplicitOemEqIntent()
    if (oemPair != null) {
      return SystemAudioEffectsMeta(
        supported = true,
        panelTitle = friendlySystemEqTitle(oemPair.second),
        packageName = oemPair.second,
        isNativeEffectPanel = true
      )
    }

    val soundSettingsIntent = Intent(Settings.ACTION_SOUND_SETTINGS)
    val resolvedSettings = resolveActivityCompat(soundSettingsIntent)
    if (resolvedSettings != null) {
      return SystemAudioEffectsMeta(
        supported = true,
        panelTitle = "Device Sound Settings",
        packageName = resolvedSettings.activityInfo?.packageName.orEmpty(),
        isNativeEffectPanel = false
      )
    }

    return SystemAudioEffectsMeta(
      supported = false,
      panelTitle = "Device Sound Effects",
      packageName = "",
      isNativeEffectPanel = false
    )
  }

  private fun getSystemAudioEffectsInfoJson(): String {
    val info = detectSystemAudioEffects()
    return JSONObject()
      .put("supported", info.supported)
      .put("panelTitle", info.panelTitle)
      .put("packageName", info.packageName)
      .put("isNativeEffectPanel", info.isNativeEffectPanel)
      .put("manufacturer", Build.MANUFACTURER ?: "")
      .toString()
  }

  @Suppress("DEPRECATION")
  private fun openSystemAudioEffectsPanel(): Boolean {
    var sessionId = mediaService?.getActiveAudioSessionId() ?: 0
    if (sessionId <= 0) {
      sessionId = try {
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
          am?.generateAudioSessionId() ?: 0
        } else 0
      } catch (_: Exception) {
        0
      }
    }
    val effectIntent = buildSystemEffectPanelIntent(sessionId)
    return try {
      if (resolveActivityCompat(effectIntent) != null) {
        runOnUiThread {
          try {
            startActivityForResult(effectIntent, 902)
          } catch (_: Exception) {
            try {
              effectIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              startActivity(effectIntent)
            } catch (_: Exception) {
            }
          }
        }
        true
      } else {
        val oemPair = resolveExplicitOemEqIntent()
        if (oemPair != null) {
          val oemIntent = oemPair.first.apply {
            putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
            putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
            putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
          }
          runOnUiThread {
            try {
              startActivityForResult(oemIntent, 902)
            } catch (_: Exception) {
              try {
                oemIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(oemIntent)
              } catch (_: Exception) {
              }
            }
          }
          true
        } else {
          val settingsIntent = Intent(Settings.ACTION_SOUND_SETTINGS)
          if (resolveActivityCompat(settingsIntent) != null) {
            runOnUiThread {
              try {
                startActivity(settingsIntent)
              } catch (_: Exception) {
              }
            }
            true
          } else {
            false
          }
        }
      }
    } catch (_: Exception) {
      false
    }
  }

  private fun decodeBase64Png(rawBase64: String): ByteArray {
    val clean = rawBase64.substringAfter("base64,", rawBase64).trim()
    return Base64.decode(clean, Base64.DEFAULT)
  }

  private fun sanitizePosterFilename(raw: String): String {
    val base = raw.replace(Regex("[^A-Za-z0-9._-]+"), "_").trim('_')
    val withPrefix = if (base.isNotBlank()) base else "verspor_lyric_card"
    return if (withPrefix.endsWith(".png", ignoreCase = true)) withPrefix else "$withPrefix.png"
  }

  private fun savePosterImageToGallery(base64Png: String, fileName: String): String {
    return try {
      val bytes = decodeBase64Png(base64Png)
      if (bytes.isEmpty()) {
        return JSONObject().put("ok", false).put("error", "Empty image payload").toString()
      }
      val safeName = sanitizePosterFilename(fileName)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.Images.Media.DISPLAY_NAME, safeName)
          put(MediaStore.Images.Media.MIME_TYPE, "image/png")
          put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Verspor")
          put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
          ?: throw IllegalStateException("Could not create MediaStore gallery entry")
        try {
          contentResolver.openOutputStream(uri)?.use { out ->
            out.write(bytes)
            out.flush()
          } ?: throw IllegalStateException("Could not open gallery output stream")
          values.clear()
          values.put(MediaStore.Images.Media.IS_PENDING, 0)
          contentResolver.update(uri, values, null, null)
          JSONObject().put("ok", true).put("location", "Pictures/Verspor/$safeName").toString()
        } catch (inner: Exception) {
          try {
            contentResolver.delete(uri, null, null)
          } catch (_: Exception) {
          }
          throw inner
        }
      } else {
        @Suppress("DEPRECATION")
        val publicPictures = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Verspor")
        val targetDir = try {
          if (!publicPictures.exists()) publicPictures.mkdirs()
          if (publicPictures.exists() && publicPictures.canWrite()) publicPictures
          else File(getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: filesDir, "Verspor").apply { mkdirs() }
        } catch (_: Exception) {
          File(getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: filesDir, "Verspor").apply { mkdirs() }
        }
        val outFile = File(targetDir, safeName)
        FileOutputStream(outFile).use { out ->
          out.write(bytes)
          out.flush()
        }
        MediaScannerConnection.scanFile(this, arrayOf(outFile.absolutePath), arrayOf("image/png"), null)
        JSONObject().put("ok", true).put("location", outFile.absolutePath).toString()
      }
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Failed to save image").toString()
    }
  }

  private fun sharePosterImageSheet(base64Png: String, fileName: String, title: String, text: String): Boolean {
    return try {
      val bytes = decodeBase64Png(base64Png)
      if (bytes.isEmpty()) return false
      val safeName = sanitizePosterFilename(fileName)
      val shareDir = File(cacheDir, "shared_cards").apply { mkdirs() }
      // Prune older temporary poster files so cache stays lightweight
      shareDir.listFiles()?.forEach { old ->
        if (System.currentTimeMillis() - old.lastModified() > 24L * 60L * 60L * 1000L) {
          old.delete()
        }
      }
      val outFile = File(shareDir, safeName)
      FileOutputStream(outFile).use { out ->
        out.write(bytes)
        out.flush()
      }
      val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", outFile)
      val shareTitle = title.ifBlank { "Verspor Hi-Fi Lyric Card" }
      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = "image/png"
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, shareTitle)
        if (text.isNotBlank()) {
          putExtra(Intent.EXTRA_TEXT, text)
        }
        clipData = ClipData.newRawUri(shareTitle, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(sendIntent, shareTitle).apply {
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      runOnUiThread {
        startActivity(chooser)
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun sanitizeGenericFilename(raw: String, fallbackName: String, ext: String): String {
    val base = raw.replace(Regex("[^A-Za-z0-9._-]+"), "_").trim('_')
    val withPrefix = if (base.isNotBlank()) base else fallbackName
    return if (withPrefix.endsWith(".$ext", ignoreCase = true)) withPrefix else "$withPrefix.$ext"
  }

  private fun saveLocalBackupFileToPhone(jsonContent: String, fileName: String): String {
    return try {
      val bytes = jsonContent.toByteArray(Charsets.UTF_8)
      if (bytes.isEmpty()) {
        return JSONObject().put("ok", false).put("error", "Empty backup data").toString()
      }
      val safeName = sanitizeGenericFilename(fileName, "verspor_backup", "json")
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.Downloads.DISPLAY_NAME, safeName)
          put(MediaStore.Downloads.MIME_TYPE, "application/json")
          put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/Verspor")
          put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
          ?: throw IllegalStateException("Could not create Downloads entry")
        try {
          contentResolver.openOutputStream(uri)?.use { out ->
            out.write(bytes)
            out.flush()
          } ?: throw IllegalStateException("Could not write backup stream")
          values.clear()
          values.put(MediaStore.Downloads.IS_PENDING, 0)
          contentResolver.update(uri, values, null, null)
          JSONObject().put("ok", true).put("location", "Downloads/Verspor/$safeName").toString()
        } catch (inner: Exception) {
          try {
            contentResolver.delete(uri, null, null)
          } catch (_: Exception) {
          }
          throw inner
        }
      } else {
        @Suppress("DEPRECATION")
        val publicDownloads = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Verspor")
        val targetDir = try {
          if (!publicDownloads.exists()) publicDownloads.mkdirs()
          if (publicDownloads.exists() && publicDownloads.canWrite()) publicDownloads
          else File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir, "Verspor").apply { mkdirs() }
        } catch (_: Exception) {
          File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir, "Verspor").apply { mkdirs() }
        }
        val outFile = File(targetDir, safeName)
        FileOutputStream(outFile).use { out ->
          out.write(bytes)
          out.flush()
        }
        JSONObject().put("ok", true).put("location", outFile.absolutePath).toString()
      }
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Failed to save local backup").toString()
    }
  }

  private fun saveAudioClipFileToPhone(base64Wav: String, fileName: String, asRingtone: Boolean): String {
    return try {
      val clean = base64Wav.substringAfter("base64,", base64Wav).trim()
      val bytes = Base64.decode(clean, Base64.DEFAULT)
      if (bytes.isEmpty()) {
        return JSONObject().put("ok", false).put("error", "Empty audio payload").toString()
      }
      val safeName = sanitizeGenericFilename(fileName, "verspor_clip", "wav")
      val subDir = if (asRingtone) Environment.DIRECTORY_RINGTONES else Environment.DIRECTORY_MUSIC
      val displayFolder = if (asRingtone) "Ringtones/Verspor" else "Music/Verspor"

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.Audio.Media.DISPLAY_NAME, safeName)
          put(MediaStore.Audio.Media.TITLE, safeName.removeSuffix(".wav"))
          put(MediaStore.Audio.Media.MIME_TYPE, "audio/wav")
          put(MediaStore.Audio.Media.RELATIVE_PATH, "$subDir/Verspor")
          put(MediaStore.Audio.Media.IS_RINGTONE, if (asRingtone) 1 else 0)
          put(MediaStore.Audio.Media.IS_MUSIC, if (asRingtone) 0 else 1)
          put(MediaStore.Audio.Media.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values)
          ?: throw IllegalStateException("Could not create MediaStore audio entry")
        try {
          contentResolver.openOutputStream(uri)?.use { out ->
            out.write(bytes)
            out.flush()
          } ?: throw IllegalStateException("Could not write audio clip stream")
          values.clear()
          values.put(MediaStore.Audio.Media.IS_PENDING, 0)
          contentResolver.update(uri, values, null, null)
          JSONObject().put("ok", true).put("location", "$displayFolder/$safeName").toString()
        } catch (inner: Exception) {
          try {
            contentResolver.delete(uri, null, null)
          } catch (_: Exception) {
          }
          throw inner
        }
      } else {
        @Suppress("DEPRECATION")
        val publicDir = File(Environment.getExternalStoragePublicDirectory(subDir), "Verspor")
        val targetDir = try {
          if (!publicDir.exists()) publicDir.mkdirs()
          if (publicDir.exists() && publicDir.canWrite()) publicDir
          else File(getExternalFilesDir(subDir) ?: filesDir, "Verspor").apply { mkdirs() }
        } catch (_: Exception) {
          File(getExternalFilesDir(subDir) ?: filesDir, "Verspor").apply { mkdirs() }
        }
        val outFile = File(targetDir, safeName)
        FileOutputStream(outFile).use { out ->
          out.write(bytes)
          out.flush()
        }
        MediaScannerConnection.scanFile(this, arrayOf(outFile.absolutePath), arrayOf("audio/wav"), null)
        JSONObject().put("ok", true).put("location", outFile.absolutePath).toString()
      }
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Failed to save audio clip").toString()
    }
  }

  private fun openSystemSoundSettings(): Boolean {
    return try {
      val intent = Intent(Settings.ACTION_SOUND_SETTINGS)
      runOnUiThread {
        try {
          startActivity(intent)
        } catch (_: Exception) {
        }
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  @Suppress("DEPRECATION")
  private fun syncNativeSystemBars(bgHex: String, isLight: Boolean) {
    try {
      val parsed = Color.parseColor(bgHex.trim())
      window.statusBarColor = parsed
      window.navigationBarColor = parsed
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        window.isNavigationBarContrastEnforced = false
      }
      window.decorView.setBackgroundColor(parsed)
      rootContainer?.setBackgroundColor(parsed)
      if (::webView.isInitialized) {
        webView.setBackgroundColor(parsed)
      }
      val controller = WindowCompat.getInsetsController(window, webView)
      controller.isAppearanceLightStatusBars = isLight
      controller.isAppearanceLightNavigationBars = isLight
    } catch (_: Exception) {
    }
  }

  private fun fetchNativeHttpsGetAsync(requestId: String, rawUrl: String) {
    nativeHttpExecutor.execute {
      var status = 0
      var body = ""
      var conn: HttpURLConnection? = null
      try {
        val parsed = URL(rawUrl.trim())
        val host = parsed.host.lowercase()
        val allowed = host == "lrclib.net" ||
          host == "api.lyrics.ovh" ||
          host == "lyrics.ovh" ||
          host == "itunes.apple.com" ||
          host == "api.deezer.com" ||
          host == "musicbrainz.org" ||
          host == "coverartarchive.org"
        if (parsed.protocol.equals("https", ignoreCase = true) && allowed) {
          conn = (parsed.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = 9000
            readTimeout = 10000
            setRequestProperty("User-Agent", "VersporHiFi/2.0 (Android; lossless-player)")
            setRequestProperty("Accept", "application/json, text/plain, */*")
          }
          status = conn.responseCode
          val stream = if (status in 200..299) conn.inputStream else conn.errorStream
          if (stream != null) {
            body = stream.bufferedReader(Charsets.UTF_8).use { it.readText() }
          }
        } else {
          status = 403
          body = "{\"error\":\"Domain not permitted\"}"
        }
      } catch (e: Exception) {
        status = 0
        body = e.message ?: "Network request failed"
      } finally {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
        }
      }
      val safeStatus = status
      val quotedId = JSONObject.quote(requestId)
      val quotedBody = JSONObject.quote(body)
      runOnUiThread {
        if (::webView.isInitialized) {
          webView.evaluateJavascript(
            "window.__vesperNativeHttpCallback && window.__vesperNativeHttpCallback($quotedId, $safeStatus, $quotedBody);",
            null
          )
        }
      }
    }
  }

  private fun saveTextDownloadFileToPhone(
    content: String,
    fileName: String,
    subFolder: String,
    mimeType: String
  ): String {
    return try {
      val bytes = content.toByteArray(Charsets.UTF_8)
      if (bytes.isEmpty()) {
        return JSONObject().put("ok", false).put("error", "Empty file content").toString()
      }
      val cleanFolder = subFolder.replace(Regex("[^A-Za-z0-9_-]+"), "").ifBlank { "Exports" }
      val ext = fileName.substringAfterLast('.', "txt").lowercase().replace(Regex("[^a-z0-9]"), "").ifBlank { "txt" }
      val safeName = sanitizeGenericFilename(fileName, "verspor_export", ext)
      val resolvedMime = mimeType.ifBlank { "text/plain" }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val relPath = "${Environment.DIRECTORY_DOWNLOADS}/Verspor/$cleanFolder"
        val values = ContentValues().apply {
          put(MediaStore.Downloads.DISPLAY_NAME, safeName)
          put(MediaStore.Downloads.MIME_TYPE, resolvedMime)
          put(MediaStore.Downloads.RELATIVE_PATH, relPath)
          put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
          ?: throw IllegalStateException("Could not create Downloads entry")
        try {
          contentResolver.openOutputStream(uri)?.use { out ->
            out.write(bytes)
            out.flush()
          } ?: throw IllegalStateException("Could not open output stream")
          values.clear()
          values.put(MediaStore.Downloads.IS_PENDING, 0)
          contentResolver.update(uri, values, null, null)
          JSONObject().put("ok", true).put("location", "Downloads/Verspor/$cleanFolder/$safeName").toString()
        } catch (inner: Exception) {
          try {
            contentResolver.delete(uri, null, null)
          } catch (_: Exception) {
          }
          throw inner
        }
      } else {
        @Suppress("DEPRECATION")
        val publicDownloads = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Verspor/$cleanFolder")
        val targetDir = try {
          if (!publicDownloads.exists()) publicDownloads.mkdirs()
          if (publicDownloads.exists() && publicDownloads.canWrite()) publicDownloads
          else File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir, "Verspor/$cleanFolder").apply { mkdirs() }
        } catch (_: Exception) {
          File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir, "Verspor/$cleanFolder").apply { mkdirs() }
        }
        val outFile = File(targetDir, safeName)
        FileOutputStream(outFile).use { out ->
          out.write(bytes)
          out.flush()
        }
        MediaScannerConnection.scanFile(this, arrayOf(outFile.absolutePath), arrayOf(resolvedMime), null)
        JSONObject().put("ok", true).put("location", outFile.absolutePath).toString()
      }
    } catch (e: Exception) {
      JSONObject().put("ok", false).put("error", e.message ?: "Failed to save file").toString()
    }
  }

  private fun shareTextFileSheet(
    content: String,
    fileName: String,
    title: String,
    mimeType: String
  ): Boolean {
    return try {
      val bytes = content.toByteArray(Charsets.UTF_8)
      if (bytes.isEmpty()) return false
      val ext = fileName.substringAfterLast('.', "lrc").lowercase().replace(Regex("[^a-z0-9]"), "").ifBlank { "lrc" }
      val safeName = sanitizeGenericFilename(fileName, "lyrics", ext)
      val shareDir = File(cacheDir, "shared_docs").apply { mkdirs() }
      shareDir.listFiles()?.forEach { old ->
        if (System.currentTimeMillis() - old.lastModified() > 24L * 60L * 60L * 1000L) {
          old.delete()
        }
      }
      val outFile = File(shareDir, safeName)
      FileOutputStream(outFile).use { out ->
        out.write(bytes)
        out.flush()
      }
      val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", outFile)
      val shareTitle = title.ifBlank { safeName }
      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = mimeType.ifBlank { "text/plain" }
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, shareTitle)
        clipData = ClipData.newRawUri(shareTitle, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(sendIntent, shareTitle).apply {
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      runOnUiThread {
        startActivity(chooser)
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun applyShowWhenLocked(enabled: Boolean) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        setShowWhenLocked(enabled)
      }
      @Suppress("DEPRECATION")
      if (enabled) {
        window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
      } else {
        window.clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED)
      }
    } catch (_: Exception) {
    }
  }

  private fun isDeviceAdminActive(): Boolean {
    return try {
      val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager ?: return false
      val admin = ComponentName(this, VesperDeviceAdminReceiver::class.java)
      dpm.isAdminActive(admin)
    } catch (_: Exception) {
      false
    }
  }

  private fun lockDeviceNowIfPermitted(): Boolean {
    return try {
      val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager ?: return false
      val admin = ComponentName(this, VesperDeviceAdminReceiver::class.java)
      if (dpm.isAdminActive(admin)) {
        dpm.lockNow()
        true
      } else {
        false
      }
    } catch (_: SecurityException) {
      false
    } catch (_: Exception) {
      false
    }
  }

  private fun isIgnoringBatteryOptimizations(): Boolean {
    return try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
      val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
      pm.isIgnoringBatteryOptimizations(packageName)
    } catch (_: Exception) {
      true
    }
  }

  @SuppressLint("BatteryLife")
  private fun requestIgnoreBatteryOptimizations(): Boolean {
    return try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
      if (isIgnoringBatteryOptimizations()) return true
      val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
        data = Uri.parse("package:$packageName")
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      startActivity(intent)
      true
    } catch (_: Exception) {
      try {
        startActivity(
          Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
        )
        true
      } catch (_: Exception) {
        false
      }
    }
  }

  private fun getPocketGuardLockStatusJson(): String {
    val supportsFp = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
    val accessibilityReady =
      supportsFp && VesperScreenLockAccessibilityService.canPerformFingerprintSafeLock()
    val accessibilityEnabled =
      supportsFp && VesperScreenLockAccessibilityService.isServiceEnabled(this)
    val accessibilityReconnecting =
      supportsFp && VesperScreenLockAccessibilityService.isReconnecting(this)
    val adminActive = isDeviceAdminActive()
    val mode = when {
      accessibilityReady -> "fingerprint"
      !supportsFp && adminActive -> "admin-legacy"
      else -> "overlay"
    }
    return JSONObject()
      .put("mode", mode)
      .put("accessibilityEnabled", accessibilityEnabled)
      .put("accessibilityReady", accessibilityReady)
      .put("accessibilityReconnecting", accessibilityReconnecting)
      .put("deviceAdminActive", adminActive)
      .put("supportsFingerprintLock", supportsFp)
      .toString()
  }

  private fun openFingerprintLockSettings(): Boolean {
    return try {
      val componentStr = ComponentName(this, VesperScreenLockAccessibilityService::class.java).flattenToString()
      val bundle = Bundle().apply {
        putString(":settings:fragment_args_key", componentStr)
      }
      val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        putExtra(":settings:fragment_args_key", componentStr)
        putExtra(":settings:show_fragment_args", bundle)
      }
      startActivity(intent)
      true
    } catch (_: Exception) {
      try {
        startActivity(
          Intent(Settings.ACTION_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
        )
        true
      } catch (_: Exception) {
        false
      }
    }
  }

  private fun lockScreenNowViaPreferredMethod(): Boolean {
    // Priority 1 (Android 9+): GLOBAL_ACTION_LOCK_SCREEN behaves like the Power button,
    // keeping Fingerprint, Face Unlock, and Smart Lock working 100% natively!
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      if (VesperScreenLockAccessibilityService.lockScreenNow()) {
        return true
      }
      // Do NOT fall back to DevicePolicyManager.lockNow() on Android 9+ because Device Admin
      // hard-blocks Fingerprint and Face Unlock by Android OS security policy.
      return false
    }
    // Legacy Android 8 fallback (GLOBAL_ACTION_LOCK_SCREEN did not exist prior to API 28)
    return lockDeviceNowIfPermitted()
  }

  private fun canSleepScreenSafely(): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      VesperScreenLockAccessibilityService.canPerformFingerprintSafeLock()
    } else {
      isDeviceAdminActive()
    }
  }

  private fun cancelPendingPocketGuardLock() {
    pendingLockRunnable?.let { pocketGuardLockHandler.removeCallbacks(it) }
    pendingLockRunnable = null
    VesperScreenLockAccessibilityService.cancelPendingLock()
  }

  private fun setWindowBrightness(brightness: Float) {
    try {
      val lp = window.attributes
      lp.screenBrightness = brightness
      window.attributes = lp
    } catch (_: Exception) {
    }
  }

  private fun isAccessibilityReconnecting(): Boolean {
    return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
      VesperScreenLockAccessibilityService.isReconnecting(this)
  }

  private fun scheduleHardwareLockWithFallback(delayMs: Long) {
    pendingLockRunnable?.let { pocketGuardLockHandler.removeCallbacks(it) }
    val runnable = Runnable {
      pendingLockRunnable = null
      if (!pocketGuardActive) return@Runnable
      val locked = lockScreenNowViaPreferredMethod()
      if (!locked) {
        // Restore readable brightness if lock service transiently dropped,
        // and queue lock execution the instant Android rebinds it.
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
        if (isAccessibilityReconnecting()) {
          VesperScreenLockAccessibilityService.requestPendingLock(4000L)
        }
      }
    }
    pendingLockRunnable = runnable
    pocketGuardLockHandler.postDelayed(runnable, delayMs)
  }

  private fun sleepScreenWithGuardPrepared(): Boolean {
    val canLock = canSleepScreenSafely()
    val reconnecting = !canLock && isAccessibilityReconnecting()
    runOnUiThread {
      applyShowWhenLocked(true)
      try {
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      } catch (_: Exception) {
      }
      if (canLock) {
        setWindowBrightness(0.01f)
        scheduleHardwareLockWithFallback(120L)
      } else if (reconnecting) {
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
        VesperScreenLockAccessibilityService.requestPendingLock(4000L)
      } else {
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
      }
    }
    return canLock || reconnecting
  }

  private fun engagePocketGuardLock(): Boolean {
    pocketGuardActive = true
    val canLock = canSleepScreenSafely()
    val reconnecting = !canLock && isAccessibilityReconnecting()
    runOnUiThread {
      // Keep showWhenLocked = true so Pocket Touch Guard renders ON the Lock Screen
      // (user sees the OLED black guard immediately upon waking).
      applyShowWhenLocked(true)
      try {
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      } catch (_: Exception) {
      }
      if (canLock) {
        // Give WebView ~180ms to paint the OLED black Pocket Guard overlay before sleeping the display,
        // preventing any bright Now Playing flash right before lock.
        setWindowBrightness(0.01f)
        scheduleHardwareLockWithFallback(180L)
      } else if (reconnecting) {
        // Accessibility is already granted in Settings; wait for OS rebind and lock automatically
        // without kicking the user back into Settings or stranding the screen at 1% brightness.
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
        VesperScreenLockAccessibilityService.requestPendingLock(4500L)
      } else {
        setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
      }
    }
    return true
  }

  private fun releasePocketGuardLock() {
    pocketGuardActive = false
    runOnUiThread {
      cancelPendingPocketGuardLock()
      applyShowWhenLocked(false)
      setWindowBrightness(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
      // Passing Pocket Touch Guard cleanly dismisses keyguard or prompts Fingerprint/Face immediately.
      try {
        val km = getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
        if (km != null && km.isKeyguardLocked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          km.requestDismissKeyguard(this, null)
        }
      } catch (_: Exception) {
      }
    }
  }

  private fun parseMediaId(raw: String): Long? {
    val clean = raw.trim().substringBefore('?')
    return when {
      clean.startsWith("android-ms-") -> clean.removePrefix("android-ms-").toLongOrNull()
      clean.contains("/vesper-media/") -> clean.substringAfterLast("/vesper-media/").toLongOrNull()
      clean.startsWith("content://") -> clean.substringAfterLast('/').toLongOrNull()
      else -> clean.toLongOrNull()
    }
  }

  private fun resolveAudioUri(raw: String): Pair<Long?, Uri>? {
    val trimmed = raw.trim()
    val mediaId = parseMediaId(trimmed)
    if (mediaId != null) {
      return Pair(mediaId, ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, mediaId))
    }
    if (trimmed.startsWith("content://")) {
      return Pair(null, Uri.parse(trimmed))
    }
    return null
  }

  private fun notifyEmbedTagsResult(requestId: String, jsonResult: String) {
    val quotedId = JSONObject.quote(requestId)
    val quotedRes = JSONObject.quote(jsonResult)
    runOnUiThread {
      if (::webView.isInitialized) {
        webView.evaluateJavascript(
          "window.__vesperOnEmbedTagsResult && window.__vesperOnEmbedTagsResult($quotedId, $quotedRes);",
          null
        )
      }
    }
  }

  private fun notifyBatchWritePermissionResult(requestId: String, granted: Boolean) {
    val quotedId = JSONObject.quote(requestId)
    runOnUiThread {
      if (::webView.isInitialized) {
        webView.evaluateJavascript(
          "window.__vesperOnBatchWritePermissionResult && window.__vesperOnBatchWritePermissionResult($quotedId, $granted);",
          null
        )
      }
    }
  }

  private fun writeTempFileIntoMediaUri(mediaUri: Uri, tempFile: File) {
    val pfd = contentResolver.openFileDescriptor(mediaUri, "rw")
    if (pfd != null) {
      pfd.use { descriptor ->
        FileOutputStream(descriptor.fileDescriptor).use { fos ->
          fos.channel.truncate(0L)
          fos.channel.position(0L)
          FileInputStream(tempFile).use { fis ->
            val buf = ByteArray(65536)
            while (true) {
              val n = fis.read(buf)
              if (n <= 0) break
              fos.write(buf, 0, n)
            }
            fos.flush()
            try {
              descriptor.fileDescriptor.sync()
            } catch (_: Exception) {
            }
          }
        }
      }
      return
    }
    contentResolver.openOutputStream(mediaUri, "wt")?.use { out ->
      FileInputStream(tempFile).use { fis ->
        val buf = ByteArray(65536)
        while (true) {
          val n = fis.read(buf)
          if (n <= 0) break
          out.write(buf, 0, n)
        }
        out.flush()
      }
    } ?: throw IllegalStateException("Could not open writable stream for media file.")
  }

  private fun refreshMediaStoreAfterWrite(mediaUri: Uri) {
    try {
      @Suppress("DEPRECATION")
      contentResolver.query(mediaUri, arrayOf(MediaStore.Audio.Media.DATA), null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          val path = c.getString(0)
          if (!path.isNullOrBlank()) {
            MediaScannerConnection.scanFile(this, arrayOf(path), null, null)
          }
        }
      }
    } catch (_: Exception) {
    }
  }

  private fun finalizePendingMediaWrite(pending: PendingMediaWrite) {
    try {
      writeTempFileIntoMediaUri(pending.mediaUri, pending.tempFile)
      refreshMediaStoreAfterWrite(pending.mediaUri)
      val freshArtUrl = if (pending.embeddedArt && pending.mediaId != null) {
        "https://appassets.androidplatform.net/vesper-track-art/${pending.mediaId}?v=${System.currentTimeMillis()}"
      } else {
        null
      }
      val okJson = JSONObject()
        .put("ok", true)
        .put("format", pending.format)
        .put("writtenToDisk", true)
      if (freshArtUrl != null) {
        okJson.put("artUrl", freshArtUrl)
      }
      notifyEmbedTagsResult(pending.requestId, okJson.toString())
    } catch (e: Exception) {
      notifyEmbedTagsResult(
        pending.requestId,
        JSONObject()
          .put("ok", false)
          .put("error", e.message ?: "Failed committing file changes.")
          .toString()
      )
    } finally {
      try {
        pending.tempFile.delete()
      } catch (_: Exception) {
      }
    }
  }

  private fun embedMetadataInAudioFileAsync(requestId: String, trackIdOrUri: String, payloadJson: String) {
    nativeHttpExecutor.execute {
      var tempOut: File? = null
      try {
        val resolved = resolveAudioUri(trackIdOrUri)
          ?: throw IllegalArgumentException("Audio track URI is not a writable device MediaStore item.")
        val (mediaId, mediaUri) = resolved
        val req = AudioTagWriter.parseRequest(payloadJson)
        val artPair = AudioTagWriter.resolveArtworkBytes(req)
        tempOut = File(cacheDir, "tag_write_${System.nanoTime()}.tmp")
        val format = AudioTagWriter.writeTaggedCopy(this, mediaUri, tempOut, req, artPair)
        val pending = PendingMediaWrite(
          requestId = requestId,
          mediaId = mediaId,
          mediaUri = mediaUri,
          tempFile = tempOut,
          format = format,
          embeddedArt = artPair != null
        )

        try {
          writeTempFileIntoMediaUri(mediaUri, tempOut)
          refreshMediaStoreAfterWrite(mediaUri)
          try {
            tempOut.delete()
          } catch (_: Exception) {
          }
          val freshArtUrl = if (artPair != null && mediaId != null) {
            "https://appassets.androidplatform.net/vesper-track-art/$mediaId?v=${System.currentTimeMillis()}"
          } else {
            null
          }
          val okJson = JSONObject()
            .put("ok", true)
            .put("format", format)
            .put("writtenToDisk", true)
          if (freshArtUrl != null) {
            okJson.put("artUrl", freshArtUrl)
          }
          notifyEmbedTagsResult(requestId, okJson.toString())
        } catch (sec: SecurityException) {
          val sender = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> {
              MediaStore.createWriteRequest(contentResolver, listOf(mediaUri)).intentSender
            }
            Build.VERSION.SDK_INT == Build.VERSION_CODES.Q && sec is RecoverableSecurityException -> {
              sec.userAction.actionIntent.intentSender
            }
            else -> null
          }
          if (sender != null) {
            pendingMediaWrite = pending
            runOnUiThread {
              try {
                mediaWriteLauncher.launch(IntentSenderRequest.Builder(sender).build())
              } catch (launchErr: Exception) {
                pendingMediaWrite = null
                try {
                  tempOut.delete()
                } catch (_: Exception) {
                }
                notifyEmbedTagsResult(
                  requestId,
                  JSONObject().put("ok", false).put("error", launchErr.message ?: "Write prompt failed.").toString()
                )
              }
            }
          } else {
            throw sec
          }
        }
      } catch (e: Exception) {
        try {
          tempOut?.delete()
        } catch (_: Exception) {
        }
        notifyEmbedTagsResult(
          requestId,
          JSONObject()
            .put("ok", false)
            .put("error", e.message ?: "Failed embedding tags into audio file.")
            .toString()
        )
      }
    }
  }

  private fun requestBatchMediaWriteAsync(requestId: String, trackIdsJson: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
      notifyBatchWritePermissionResult(requestId, true)
      return
    }
    try {
      val arr = JSONArray(trackIdsJson)
      val uris = ArrayList<Uri>(arr.length())
      for (i in 0 until arr.length()) {
        val raw = arr.optString(i)
        resolveAudioUri(raw)?.second?.let { uris.add(it) }
      }
      if (uris.isEmpty()) {
        notifyBatchWritePermissionResult(requestId, true)
        return
      }
      val sender = MediaStore.createWriteRequest(contentResolver, uris).intentSender
      pendingBatchPermissionReqId = requestId
      runOnUiThread {
        try {
          batchMediaWriteLauncher.launch(IntentSenderRequest.Builder(sender).build())
        } catch (_: Exception) {
          pendingBatchPermissionReqId = null
          notifyBatchWritePermissionResult(requestId, false)
        }
      }
    } catch (_: Exception) {
      notifyBatchWritePermissionResult(requestId, false)
    }
  }

  companion object {
    const val ACTION_USB_PERMISSION = "com.vesper.hifi.USB_PERMISSION"
  }
}

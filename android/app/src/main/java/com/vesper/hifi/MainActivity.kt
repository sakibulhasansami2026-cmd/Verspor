package com.vesper.hifi

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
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
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.util.Size
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewFeature
import com.vesper.hifi.bridge.VesperAndroidBridge
import com.vesper.hifi.lock.VesperDeviceAdminReceiver
import com.vesper.hifi.media.VesperMediaService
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

  private lateinit var webView: WebView
  private lateinit var assetLoader: WebViewAssetLoader
  private var mediaService: VesperMediaService? = null
  private var serviceBound = false
  private var filePathCallback: ValueCallback<Array<Uri>>? = null
  private var pendingInstallApkFile: File? = null
  @Volatile private var pocketGuardActive: Boolean = false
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
      filePathCallback?.onReceiveValue(uris.toTypedArray())
      filePathCallback = null
    }

  private val unknownSourcesLauncher =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
      val apkFile = pendingInstallApkFile ?: return@registerForActivityResult
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
        pendingInstallApkFile = null
        launchApkInstallerIntent(apkFile)
      } else {
        notifyApkUpdateProgress(
          100,
          "permission_required",
          "Please allow installing updates from Verspor in Android Settings."
        )
      }
    }

  private val deviceAdminLauncher =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
      if (result.resultCode == Activity.RESULT_OK && pocketGuardActive) {
        lockDeviceNowIfPermitted()
      }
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
      mediaService?.onUsbAudioDevicesChanged()
      notifyUsbChanged()
    }

    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) {
      mediaService?.onUsbAudioDevicesChanged()
      notifyUsbChanged()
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
      mediaService?.onUsbAudioDevicesChanged()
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
      setBackgroundColor(Color.parseColor("#090A0F"))
    }
    setContentView(webView)
    syncNativeSystemBars("#090A0F", false)

    webView.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      databaseEnabled = true
      mediaPlaybackRequiresUserGesture = false
      allowFileAccess = true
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
        val mimeTypes = arrayOf("audio/*", "*/*")
        filePickerLauncher.launch(mimeTypes)
        return true
      }
    }

    webView.webViewClient = object : WebViewClient() {
      override fun onPageFinished(view: WebView?, url: String?) {
        super.onPageFinished(view, url)
        syncActiveServiceSnapshotToWeb()
        notifyHardwareVolumeChanged()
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

        return assetLoader.shouldInterceptRequest(url)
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
  }

  override fun onResume() {
    super.onResume()
    syncActiveServiceSnapshotToWeb()
    notifyHardwareVolumeChanged()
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      ContextCompat.startForegroundService(this, serviceIntent)
    } else {
      startService(serviceIntent)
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
        val baos = ByteArrayOutputStream()
        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, baos)
        WebResourceResponse("image/jpeg", null, 200, "OK", headers, ByteArrayInputStream(baos.toByteArray()))
      } else {
        val legacyUri = Uri.parse("content://media/external/audio/albumart/$albumId")
        val stream = contentResolver.openInputStream(legacyUri) ?: return null
        WebResourceResponse("image/jpeg", null, 200, "OK", headers, stream)
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun startApkUpdateDownload(apkUrl: String, versionName: String): Boolean {
    if (!apkUrl.startsWith("https://")) {
      notifyApkUpdateProgress(0, "error", "Update URL must start with https://")
      return false
    }
    Thread {
      var conn: HttpURLConnection? = null
      try {
        notifyApkUpdateProgress(4, "downloading", "Connecting to update server...")
        var currentUrl = apkUrl
        var redirects = 0
        while (redirects < 6) {
          val opened = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 15000
            readTimeout = 30000
            requestMethod = "GET"
          }
          val code = opened.responseCode
          if (code in 300..399) {
            val loc = opened.getHeaderField("Location")
            opened.disconnect()
            if (loc.isNullOrBlank() || !loc.startsWith("https://")) {
              throw IllegalStateException("Redirect target must use HTTPS")
            }
            currentUrl = loc
            redirects++
          } else {
            conn = opened
            break
          }
        }
        val activeConn = conn ?: throw IllegalStateException("Too many redirects")
        if (activeConn.responseCode !in 200..299) {
          throw IllegalStateException("Download failed (HTTP ${activeConn.responseCode})")
        }
        val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
        val targetApk = File(updatesDir, "vesper-hifi-update.apk")
        val totalBytes = activeConn.contentLengthLong
        var downloaded = 0L
        var lastPct = -1

        activeConn.inputStream.use { input ->
          FileOutputStream(targetApk).use { output ->
            val buf = ByteArray(16384)
            while (true) {
              val read = input.read(buf)
              if (read <= 0) break
              output.write(buf, 0, read)
              downloaded += read
              if (totalBytes > 0) {
                val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(5, 99)
                if (pct != lastPct && (pct % 5 == 0 || pct == 99)) {
                  lastPct = pct
                  notifyApkUpdateProgress(pct, "downloading", "Downloading v$versionName ($pct%)...")
                }
              }
            }
            output.flush()
          }
        }

        notifyApkUpdateProgress(100, "installing", "Opening Android package installer...")
        runOnUiThread {
          installApkOrRequestPermission(targetApk)
        }
      } catch (e: Exception) {
        notifyApkUpdateProgress(0, "error", e.message ?: "Failed to download APK update.")
      } finally {
        try {
          conn?.disconnect()
        } catch (_: Exception) {
        }
      }
    }.start()
    return true
  }

  private fun installApkOrRequestPermission(apkFile: File) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
      pendingInstallApkFile = apkFile
      notifyApkUpdateProgress(
        100,
        "permission_required",
        "Enable 'Install unknown apps' for Verspor Hi-Fi to finish updating."
      )
      val intent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:$packageName")
      )
      unknownSourcesLauncher.launch(intent)
      return
    }
    launchApkInstallerIntent(apkFile)
  }

  private fun launchApkInstallerIntent(apkFile: File) {
    val contentUri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apkFile)
    val installIntent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(contentUri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    startActivity(installIntent)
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
    try {
      unregisterReceiver(usbReceiver)
    } catch (_: Exception) {
    }
    try {
      unregisterReceiver(volumeReceiver)
    } catch (_: Exception) {
    }
    val audioMgr = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    audioMgr.unregisterAudioDeviceCallback(audioDeviceCallback)
    if (serviceBound) {
      unbindService(serviceConnection)
      serviceBound = false
    }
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

  private fun detectSystemAudioEffects(): SystemAudioEffectsMeta {
    val sessionId = mediaService?.getActiveAudioSessionId() ?: 0
    val effectIntent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
      putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
      putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
      putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
    }
    val resolvedEffect = resolveActivityCompat(effectIntent)
    if (resolvedEffect != null) {
      val resolvedPkg = resolvedEffect.activityInfo?.packageName.orEmpty()
      val pkgLower = resolvedPkg.lowercase()
      val rawLabel = try {
        resolvedEffect.loadLabel(packageManager)?.toString()?.trim().orEmpty()
      } catch (_: Exception) {
        ""
      }
      val labelLower = rawLabel.lowercase()
      val deviceBrand = "${Build.MANUFACTURER} ${Build.BRAND}".lowercase()

      val friendlyName = when {
        pkgLower.contains("vivo") ||
          pkgLower.contains("bbk") ||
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

      return SystemAudioEffectsMeta(
        supported = true,
        panelTitle = friendlyName,
        packageName = resolvedPkg,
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
    val sessionId = mediaService?.getActiveAudioSessionId() ?: 0
    val effectIntent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL).apply {
      putExtra(AudioEffect.EXTRA_AUDIO_SESSION, sessionId)
      putExtra(AudioEffect.EXTRA_PACKAGE_NAME, packageName)
      putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
    }
    return try {
      if (resolveActivityCompat(effectIntent) != null) {
        runOnUiThread {
          try {
            startActivityForResult(effectIntent, 902)
          } catch (_: Exception) {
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
    } catch (_: Exception) {
      false
    }
  }

  private fun engagePocketGuardLock(): Boolean {
    pocketGuardActive = true
    runOnUiThread {
      applyShowWhenLocked(true)
      try {
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager
        val admin = ComponentName(this, VesperDeviceAdminReceiver::class.java)
        if (dpm != null && dpm.isAdminActive(admin)) {
          dpm.lockNow()
        } else if (dpm != null) {
          val intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).apply {
            putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin)
            putExtra(
              DevicePolicyManager.EXTRA_ADD_EXPLANATION,
              getString(R.string.pocket_guard_admin_desc)
            )
          }
          deviceAdminLauncher.launch(intent)
        }
      } catch (_: Exception) {
      }
    }
    return true
  }

  private fun releasePocketGuardLock() {
    pocketGuardActive = false
    runOnUiThread {
      applyShowWhenLocked(false)
    }
  }

  companion object {
    const val ACTION_USB_PERMISSION = "com.vesper.hifi.USB_PERMISSION"
  }
}

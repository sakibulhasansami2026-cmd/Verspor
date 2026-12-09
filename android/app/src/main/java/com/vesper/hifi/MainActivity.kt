package com.vesper.hifi

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.hardware.usb.UsbManager
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.provider.MediaStore
import android.util.Size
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
import androidx.core.view.WindowCompat
import androidx.webkit.WebViewAssetLoader
import com.vesper.hifi.bridge.VesperAndroidBridge
import com.vesper.hifi.media.VesperMediaService
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FileInputStream
import java.io.InputStream

class MainActivity : AppCompatActivity() {

  private lateinit var webView: WebView
  private lateinit var assetLoader: WebViewAssetLoader
  private var mediaService: VesperMediaService? = null
  private var serviceBound = false
  private var filePathCallback: ValueCallback<Array<Uri>>? = null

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

  private val usbReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      notifyUsbChanged()
    }
  }

  private val audioDeviceCallback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(addedDevices: Array<out AudioDeviceInfo>?) = notifyUsbChanged()
    override fun onAudioDevicesRemoved(removedDevices: Array<out AudioDeviceInfo>?) = notifyUsbChanged()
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
      }
      serviceBound = true
    }

    override fun onServiceDisconnected(name: ComponentName?) {
      serviceBound = false
      mediaService = null
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, true)

    assetLoader = WebViewAssetLoader.Builder()
      .setDomain("appassets.androidplatform.net")
      .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
      .build()

    webView = WebView(this)
    setContentView(webView)

    webView.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      databaseEnabled = true
      mediaPlaybackRequiresUserGesture = false
      allowFileAccess = true
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    }

    val bridge = VesperAndroidBridge(
      context = this,
      onRequestPermission = { runOnUiThread { requestStorageAndNotificationPermissions() } },
      onUpdateMediaNotification = { payload ->
        runOnUiThread {
          mediaService?.updateFromWebPayload(payload)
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
        val mimeTypes = arrayOf("audio/*", "*/*")
        filePickerLauncher.launch(mimeTypes)
        return true
      }
    }

    webView.webViewClient = object : WebViewClient() {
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

    // Bind Foreground Media Service for Notification Panel + Lock Screen Controls
    val serviceIntent = Intent(this, VesperMediaService::class.java)
    bindService(serviceIntent, serviceConnection, Context.BIND_AUTO_CREATE)

    // Register USB OTG DAC hotplug listeners
    val audioMgr = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    audioMgr.registerAudioDeviceCallback(audioDeviceCallback, null)
    val usbFilter = IntentFilter().apply {
      addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
      addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      registerReceiver(usbReceiver, usbFilter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      registerReceiver(usbReceiver, usbFilter)
    }

    requestPlaybackAudioFocus(audioMgr)

    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        if (webView.canGoBack()) webView.goBack() else finish()
      }
    })

    webView.loadUrl("https://appassets.androidplatform.net/index.html")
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

  private fun requestPlaybackAudioFocus(audioMgr: AudioManager) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        )
        .build()
      audioMgr.requestAudioFocus(req)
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
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val albumUri = ContentUris.withAppendedId(MediaStore.Audio.Albums.EXTERNAL_CONTENT_URI, albumId)
        val bmp = contentResolver.loadThumbnail(albumUri, Size(512, 512), null)
        val baos = ByteArrayOutputStream()
        bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, baos)
        WebResourceResponse("image/jpeg", null, ByteArrayInputStream(baos.toByteArray()))
      } else {
        val legacyUri = Uri.parse("content://media/external/audio/albumart/$albumId")
        val stream = contentResolver.openInputStream(legacyUri) ?: return null
        WebResourceResponse("image/jpeg", null, stream)
      }
    } catch (_: Exception) {
      null
    }
  }

  override fun onDestroy() {
    try {
      unregisterReceiver(usbReceiver)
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
}

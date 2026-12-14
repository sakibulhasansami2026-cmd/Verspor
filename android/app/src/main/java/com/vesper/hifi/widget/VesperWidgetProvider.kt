package com.vesper.hifi.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.widget.RemoteViews
import com.vesper.hifi.MainActivity
import com.vesper.hifi.R
import com.vesper.hifi.media.VesperMediaService

class VesperWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val title = prefs.getString(KEY_TITLE, "Verspor Hi-Fi") ?: "Verspor Hi-Fi"
    val artist = prefs.getString(KEY_ARTIST, context.getString(R.string.widget_default_subtitle))
      ?: context.getString(R.string.widget_default_subtitle)
    val isPlaying = prefs.getBoolean(KEY_PLAYING, false)
    val specLine = prefs.getString(KEY_SPEC, "") ?: ""

    for (widgetId in appWidgetIds) {
      val views = buildRemoteViews(context, title, artist, isPlaying, null, specLine)
      appWidgetManager.updateAppWidget(widgetId, views)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    val action = intent.action ?: return
    val mappedAction = when (action) {
      ACTION_WIDGET_PLAY_PAUSE -> VesperMediaService.ACTION_PLAY_PAUSE
      ACTION_WIDGET_NEXT -> VesperMediaService.ACTION_NEXT
      ACTION_WIDGET_PREV -> VesperMediaService.ACTION_PREV
      else -> null
    } ?: return

    val service = VesperMediaService.activeInstance
    if (service != null) {
      service.handleWidgetCommand(mappedAction)
    } else {
      val launchIntent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
      }
      try {
        context.startActivity(launchIntent)
      } catch (_: Exception) {
      }
    }
  }

  companion object {
    const val ACTION_WIDGET_PLAY_PAUSE = "com.vesper.hifi.widget.PLAY_PAUSE"
    const val ACTION_WIDGET_NEXT = "com.vesper.hifi.widget.NEXT"
    const val ACTION_WIDGET_PREV = "com.vesper.hifi.widget.PREV"

    const val EXTRA_OPEN_PLAYER = "vesper_open_player"

    private const val PREFS_NAME = "vesper_widget_state"
    private const val KEY_TITLE = "title"
    private const val KEY_ARTIST = "artist"
    private const val KEY_PLAYING = "is_playing"
    private const val KEY_SPEC = "spec_line"

    fun updateAllWidgets(
      context: Context,
      title: String,
      artist: String,
      isPlaying: Boolean,
      artwork: Bitmap?,
      specLine: String = ""
    ) {
      try {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .edit()
          .putString(KEY_TITLE, title)
          .putString(KEY_ARTIST, artist)
          .putBoolean(KEY_PLAYING, isPlaying)
          .putString(KEY_SPEC, specLine)
          .apply()

        val manager = AppWidgetManager.getInstance(context)
        val component = ComponentName(context, VesperWidgetProvider::class.java)
        val ids = manager.getAppWidgetIds(component)
        if (ids == null || ids.isEmpty()) return

        val roundedArt = createWidgetThumbnail(context, artwork)
        val views = buildRemoteViews(context, title, artist, isPlaying, roundedArt, specLine)
        manager.updateAppWidget(ids, views)
      } catch (_: Exception) {
      }
    }

    private fun buildRemoteViews(
      context: Context,
      title: String,
      artist: String,
      isPlaying: Boolean,
      roundedArt: Bitmap?,
      specLine: String
    ): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.vesper_widget)
      views.setTextViewText(R.id.widget_title, title.ifBlank { "Verspor Hi-Fi" })
      views.setTextViewText(
        R.id.widget_artist,
        artist.ifBlank { context.getString(R.string.widget_default_subtitle) }
      )
      if (specLine.isNotBlank()) {
        views.setTextViewText(R.id.widget_spec, specLine)
        views.setViewVisibility(R.id.widget_spec, android.view.View.VISIBLE)
      } else {
        views.setViewVisibility(R.id.widget_spec, android.view.View.GONE)
      }
      views.setImageViewResource(
        R.id.widget_btn_play,
        if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play
      )
      if (roundedArt != null) {
        views.setImageViewBitmap(R.id.widget_art, roundedArt)
      } else {
        views.setImageViewResource(R.id.widget_art, R.drawable.vesper_notification_fallback_art)
      }

      val openAppIntent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        putExtra(EXTRA_OPEN_PLAYER, true)
      }
      val openAppPi = PendingIntent.getActivity(
        context,
        200,
        openAppIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      views.setOnClickPendingIntent(R.id.widget_root, openAppPi)
      views.setOnClickPendingIntent(R.id.widget_art, openAppPi)

      views.setOnClickPendingIntent(
        R.id.widget_btn_prev,
        broadcastActionPi(context, ACTION_WIDGET_PREV, 201)
      )
      views.setOnClickPendingIntent(
        R.id.widget_btn_play,
        broadcastActionPi(context, ACTION_WIDGET_PLAY_PAUSE, 202)
      )
      views.setOnClickPendingIntent(
        R.id.widget_btn_next,
        broadcastActionPi(context, ACTION_WIDGET_NEXT, 203)
      )
      return views
    }

    private fun broadcastActionPi(context: Context, action: String, reqCode: Int): PendingIntent {
      val intent = Intent(context, VesperWidgetProvider::class.java).apply {
        this.action = action
      }
      return PendingIntent.getBroadcast(
        context,
        reqCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    private fun createWidgetThumbnail(context: Context, source: Bitmap?): Bitmap? {
      val bmp = source ?: try {
        BitmapFactory.decodeResource(context.resources, R.drawable.vesper_notification_fallback_art)
      } catch (_: Exception) {
        null
      } ?: return null

      return try {
        val targetSize = 144
        val scaled = Bitmap.createScaledBitmap(bmp, targetSize, targetSize, true)
        val output = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(output)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val rect = Rect(0, 0, targetSize, targetSize)
        val rectF = RectF(rect)
        val radius = 24f
        canvas.drawARGB(0, 0, 0, 0)
        canvas.drawRoundRect(rectF, radius, radius, paint)
        paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
        canvas.drawBitmap(scaled, rect, rect, paint)
        if (scaled !== bmp) scaled.recycle()
        output
      } catch (_: Exception) {
        null
      }
    }
  }
}

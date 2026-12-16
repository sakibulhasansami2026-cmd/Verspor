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
    val state = readSavedWidgetState(context)
    for (widgetId in appWidgetIds) {
      val views = buildRemoteViews(context, state.title, state.artist, state.isPlaying, null, state.specLine)
      appWidgetManager.updateAppWidget(widgetId, views)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    handleSharedWidgetReceive(context, intent)
  }

  companion object {
    const val ACTION_WIDGET_PLAY_PAUSE = "com.vesper.hifi.widget.PLAY_PAUSE"
    const val ACTION_WIDGET_NEXT = "com.vesper.hifi.widget.NEXT"
    const val ACTION_WIDGET_PREV = "com.vesper.hifi.widget.PREV"

    const val EXTRA_OPEN_PLAYER = "vesper_open_player"

    internal const val PREFS_NAME = "vesper_widget_state"
    private const val KEY_TITLE = "title"
    private const val KEY_ARTIST = "artist"
    private const val KEY_PLAYING = "is_playing"
    private const val KEY_SPEC = "spec_line"
    private const val KEY_LYRIC = "lyric_line"

    internal data class SavedWidgetState(
      val title: String,
      val artist: String,
      val isPlaying: Boolean,
      val specLine: String,
      val lyricLine: String
    )

    internal fun readSavedWidgetState(context: Context): SavedWidgetState {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val title = prefs.getString(KEY_TITLE, "Verspor Hi-Fi") ?: "Verspor Hi-Fi"
      val artist = prefs.getString(KEY_ARTIST, context.getString(R.string.widget_default_subtitle))
        ?: context.getString(R.string.widget_default_subtitle)
      val isPlaying = prefs.getBoolean(KEY_PLAYING, false)
      val specLine = prefs.getString(KEY_SPEC, "") ?: ""
      val lyricLine = prefs.getString(KEY_LYRIC, "") ?: ""
      return SavedWidgetState(title, artist, isPlaying, specLine, lyricLine)
    }

    internal fun handleSharedWidgetReceive(context: Context, intent: Intent) {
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

    fun updateAllWidgets(
      context: Context,
      title: String,
      artist: String,
      isPlaying: Boolean,
      artwork: Bitmap?,
      specLine: String = "",
      lyricLine: String = ""
    ) {
      try {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val effectiveLyric = lyricLine.ifBlank { prefs.getString(KEY_LYRIC, "") ?: "" }
        prefs.edit()
          .putString(KEY_TITLE, title)
          .putString(KEY_ARTIST, artist)
          .putBoolean(KEY_PLAYING, isPlaying)
          .putString(KEY_SPEC, specLine)
          .putString(KEY_LYRIC, lyricLine)
          .apply()

        val manager = AppWidgetManager.getInstance(context)
        val roundedArt = createWidgetThumbnail(context, artwork, 144, 24f)

        val compactComponent = ComponentName(context, VesperWidgetProvider::class.java)
        val compactIds = manager.getAppWidgetIds(compactComponent)
        if (compactIds != null && compactIds.isNotEmpty()) {
          val views = buildRemoteViews(context, title, artist, isPlaying, roundedArt, specLine)
          manager.updateAppWidget(compactIds, views)
        }

        val largeRoundedArt = if (artwork != null) createWidgetThumbnail(context, artwork, 320, 28f) else null
        VesperArtworkWidgetProvider.updateWidgets(
          context,
          manager,
          title,
          artist,
          isPlaying,
          largeRoundedArt ?: roundedArt,
          specLine
        )
        VesperStudioWidgetProvider.updateWidgets(
          context,
          manager,
          title,
          artist,
          isPlaying,
          roundedArt,
          specLine,
          lyricLine.ifBlank { effectiveLyric }
        )
        VesperMiniWidgetProvider.updateWidgets(
          context,
          manager,
          title,
          artist,
          isPlaying,
          roundedArt
        )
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

      val openAppPi = openPlayerPendingIntent(context, 200)
      views.setOnClickPendingIntent(R.id.widget_root, openAppPi)
      views.setOnClickPendingIntent(R.id.widget_art, openAppPi)

      views.setOnClickPendingIntent(
        R.id.widget_btn_prev,
        broadcastActionPi(context, VesperWidgetProvider::class.java, ACTION_WIDGET_PREV, 201)
      )
      views.setOnClickPendingIntent(
        R.id.widget_btn_play,
        broadcastActionPi(context, VesperWidgetProvider::class.java, ACTION_WIDGET_PLAY_PAUSE, 202)
      )
      views.setOnClickPendingIntent(
        R.id.widget_btn_next,
        broadcastActionPi(context, VesperWidgetProvider::class.java, ACTION_WIDGET_NEXT, 203)
      )
      return views
    }

    internal fun openPlayerPendingIntent(context: Context, reqCode: Int): PendingIntent {
      val openAppIntent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        putExtra(EXTRA_OPEN_PLAYER, true)
      }
      return PendingIntent.getActivity(
        context,
        reqCode,
        openAppIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    internal fun broadcastActionPi(
      context: Context,
      cls: Class<*>,
      action: String,
      reqCode: Int
    ): PendingIntent {
      val intent = Intent(context, cls).apply {
        this.action = action
      }
      return PendingIntent.getBroadcast(
        context,
        reqCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    internal fun createWidgetThumbnail(
      context: Context,
      source: Bitmap?,
      targetSize: Int = 144,
      radius: Float = 24f
    ): Bitmap? {
      val bmp = source ?: try {
        BitmapFactory.decodeResource(context.resources, R.drawable.vesper_notification_fallback_art)
      } catch (_: Exception) {
        null
      } ?: return null

      return try {
        val scaled = Bitmap.createScaledBitmap(bmp, targetSize, targetSize, true)
        val output = Bitmap.createBitmap(targetSize, targetSize, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(output)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val rect = Rect(0, 0, targetSize, targetSize)
        val rectF = RectF(rect)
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

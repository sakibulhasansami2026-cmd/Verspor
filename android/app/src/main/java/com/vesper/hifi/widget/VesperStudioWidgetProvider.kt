package com.vesper.hifi.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.widget.RemoteViews
import com.vesper.hifi.R

class VesperStudioWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val state = VesperWidgetProvider.readSavedWidgetState(context)
    for (widgetId in appWidgetIds) {
      val views = buildViews(
        context,
        state.title,
        state.artist,
        state.isPlaying,
        null,
        state.specLine,
        state.lyricLine
      )
      appWidgetManager.updateAppWidget(widgetId, views)
    }
  }

  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    VesperWidgetProvider.handleSharedWidgetReceive(context, intent)
  }

  companion object {
    fun updateWidgets(
      context: Context,
      manager: AppWidgetManager,
      title: String,
      artist: String,
      isPlaying: Boolean,
      roundedArt: Bitmap?,
      specLine: String,
      lyricLine: String
    ) {
      val component = ComponentName(context, VesperStudioWidgetProvider::class.java)
      val ids = manager.getAppWidgetIds(component)
      if (ids == null || ids.isEmpty()) return
      val views = buildViews(context, title, artist, isPlaying, roundedArt, specLine, lyricLine)
      manager.updateAppWidget(ids, views)
    }

    private fun buildViews(
      context: Context,
      title: String,
      artist: String,
      isPlaying: Boolean,
      roundedArt: Bitmap?,
      specLine: String,
      lyricLine: String
    ): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.vesper_widget_studio)
      views.setTextViewText(R.id.widget_studio_title, title.ifBlank { "Verspor Hi-Fi" })
      views.setTextViewText(
        R.id.widget_studio_artist,
        artist.ifBlank { context.getString(R.string.widget_default_subtitle) }
      )
      views.setTextViewText(
        R.id.widget_studio_spec,
        specLine.ifBlank { "LOSSLESS HI-FI AUDIO" }
      )
      views.setTextViewText(
        R.id.widget_studio_lyric,
        lyricLine.ifBlank { context.getString(R.string.widget_studio_lyric_fallback) }
      )
      views.setImageViewResource(
        R.id.widget_studio_btn_play,
        if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play
      )
      if (roundedArt != null) {
        views.setImageViewBitmap(R.id.widget_studio_art, roundedArt)
      } else {
        views.setImageViewResource(R.id.widget_studio_art, R.drawable.vesper_notification_fallback_art)
      }

      val openAppPi = VesperWidgetProvider.openPlayerPendingIntent(context, 220)
      views.setOnClickPendingIntent(R.id.widget_studio_root, openAppPi)
      views.setOnClickPendingIntent(R.id.widget_studio_art, openAppPi)
      views.setOnClickPendingIntent(R.id.widget_studio_lyric, openAppPi)

      views.setOnClickPendingIntent(
        R.id.widget_studio_btn_prev,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperStudioWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_PREV,
          221
        )
      )
      views.setOnClickPendingIntent(
        R.id.widget_studio_btn_play,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperStudioWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_PLAY_PAUSE,
          222
        )
      )
      views.setOnClickPendingIntent(
        R.id.widget_studio_btn_next,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperStudioWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_NEXT,
          223
        )
      )
      return views
    }
  }
}

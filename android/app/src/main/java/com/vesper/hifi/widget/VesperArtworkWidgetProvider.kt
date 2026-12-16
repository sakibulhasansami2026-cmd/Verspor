package com.vesper.hifi.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.widget.RemoteViews
import com.vesper.hifi.R

class VesperArtworkWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val state = VesperWidgetProvider.readSavedWidgetState(context)
    val fallbackArt = VesperWidgetProvider.createWidgetThumbnail(context, null, 320, 28f)
    for (widgetId in appWidgetIds) {
      val views = buildViews(context, state.title, state.artist, state.isPlaying, fallbackArt, state.specLine)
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
      specLine: String
    ) {
      val component = ComponentName(context, VesperArtworkWidgetProvider::class.java)
      val ids = manager.getAppWidgetIds(component)
      if (ids == null || ids.isEmpty()) return
      val views = buildViews(context, title, artist, isPlaying, roundedArt, specLine)
      manager.updateAppWidget(ids, views)
    }

    private fun buildViews(
      context: Context,
      title: String,
      artist: String,
      isPlaying: Boolean,
      roundedArt: Bitmap?,
      specLine: String
    ): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.vesper_widget_artwork)
      views.setTextViewText(R.id.widget_artwork_title, title.ifBlank { "Verspor Hi-Fi" })
      views.setTextViewText(
        R.id.widget_artwork_artist,
        artist.ifBlank { context.getString(R.string.widget_default_subtitle) }
      )
      if (specLine.isNotBlank()) {
        views.setTextViewText(R.id.widget_artwork_spec, specLine)
        views.setViewVisibility(R.id.widget_artwork_spec, android.view.View.VISIBLE)
      } else {
        views.setViewVisibility(R.id.widget_artwork_spec, android.view.View.GONE)
      }
      views.setImageViewResource(
        R.id.widget_artwork_btn_play,
        if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play
      )
      if (roundedArt != null) {
        views.setImageViewBitmap(R.id.widget_artwork_bg, roundedArt)
      } else {
        views.setImageViewResource(R.id.widget_artwork_bg, R.drawable.vesper_notification_fallback_art)
      }

      views.setOnClickPendingIntent(
        R.id.widget_artwork_root,
        VesperWidgetProvider.openPlayerPendingIntent(context, 210)
      )
      views.setOnClickPendingIntent(
        R.id.widget_artwork_btn_prev,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperArtworkWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_PREV,
          211
        )
      )
      views.setOnClickPendingIntent(
        R.id.widget_artwork_btn_play,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperArtworkWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_PLAY_PAUSE,
          212
        )
      )
      views.setOnClickPendingIntent(
        R.id.widget_artwork_btn_next,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperArtworkWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_NEXT,
          213
        )
      )
      return views
    }
  }
}

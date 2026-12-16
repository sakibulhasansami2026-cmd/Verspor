package com.vesper.hifi.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.widget.RemoteViews
import com.vesper.hifi.R

class VesperMiniWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray
  ) {
    val state = VesperWidgetProvider.readSavedWidgetState(context)
    for (widgetId in appWidgetIds) {
      val views = buildViews(context, state.title, state.artist, state.isPlaying, null)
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
      roundedArt: Bitmap?
    ) {
      val component = ComponentName(context, VesperMiniWidgetProvider::class.java)
      val ids = manager.getAppWidgetIds(component)
      if (ids == null || ids.isEmpty()) return
      val views = buildViews(context, title, artist, isPlaying, roundedArt)
      manager.updateAppWidget(ids, views)
    }

    private fun buildViews(
      context: Context,
      title: String,
      artist: String,
      isPlaying: Boolean,
      roundedArt: Bitmap?
    ): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.vesper_widget_mini)
      views.setTextViewText(R.id.widget_mini_title, title.ifBlank { "Verspor Hi-Fi" })
      views.setTextViewText(
        R.id.widget_mini_artist,
        artist.ifBlank { context.getString(R.string.widget_default_subtitle) }
      )
      views.setImageViewResource(
        R.id.widget_mini_btn_play,
        if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play
      )
      if (roundedArt != null) {
        views.setImageViewBitmap(R.id.widget_mini_art, roundedArt)
      } else {
        views.setImageViewResource(R.id.widget_mini_art, R.drawable.vesper_notification_fallback_art)
      }

      val openAppPi = VesperWidgetProvider.openPlayerPendingIntent(context, 230)
      views.setOnClickPendingIntent(R.id.widget_mini_root, openAppPi)
      views.setOnClickPendingIntent(R.id.widget_mini_art, openAppPi)

      views.setOnClickPendingIntent(
        R.id.widget_mini_btn_play,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperMiniWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_PLAY_PAUSE,
          231
        )
      )
      views.setOnClickPendingIntent(
        R.id.widget_mini_btn_next,
        VesperWidgetProvider.broadcastActionPi(
          context,
          VesperMiniWidgetProvider::class.java,
          VesperWidgetProvider.ACTION_WIDGET_NEXT,
          232
        )
      )
      return views
    }
  }
}

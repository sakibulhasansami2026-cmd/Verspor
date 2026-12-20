package com.vesper.hifi.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

class VesperSquareCoverWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    VesperWidgetUpdater.refreshAll(context)
  }

  override fun onEnabled(context: Context) {
    VesperWidgetUpdater.refreshAll(context)
  }
}

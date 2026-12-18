package com.vesper.hifi.media

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

/**
 * Manifest-registered BroadcastReceiver for notification action buttons & media key events.
 * Using PendingIntent.getBroadcast avoids Android 12–15 BackgroundServiceStartNotAllowedException
 * when notification Play / Next / Prev controls are tapped while paused or backgrounded.
 */
class VesperMediaButtonReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    if (intent == null) return
    val action = intent.action ?: return
    val activeService = VesperMediaService.activeInstance
    if (activeService != null) {
      activeService.handleBroadcastAction(intent)
      return
    }

    if (action == VesperMediaService.ACTION_STOP) {
      return
    }

    val serviceIntent = Intent(context, VesperMediaService::class.java).apply {
      this.action = action
      intent.extras?.let { putExtras(it) }
    }
    try {
      ContextCompat.startForegroundService(context, serviceIntent)
    } catch (_: Exception) {
      try {
        context.startService(serviceIntent)
      } catch (_: Exception) {
      }
    }
  }
}

package com.vesper.hifi.media

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.vesper.hifi.MainActivity

/**
 * Manifest-registered BroadcastReceiver for notification action buttons, widget controls & media key events.
 * Uses PendingIntent.getBroadcast to avoid Android 12–15 BackgroundServiceStartNotAllowedException.
 * When no active playback service is running, opens MainActivity cleanly instead of crashing with
 * ForegroundServiceDidNotStartInTimeException on an empty queue.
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

    val openIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra("vesper_pending_widget_action", action)
    }
    try {
      context.startActivity(openIntent)
    } catch (_: Exception) {
    }
  }
}

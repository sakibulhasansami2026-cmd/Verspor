package com.vesper.hifi.tile

import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.vesper.hifi.MainActivity
import com.vesper.hifi.R
import com.vesper.hifi.media.VesperMediaService

/**
 * Quick Settings Tile showing active track + live LRC lyric line with Play/Pause toggle.
 */
class VesperPlaybackTileService : TileService() {

  override fun onStartListening() {
    super.onStartListening()
    refreshTile()
  }

  override fun onClick() {
    super.onClick()
    val svc = VesperMediaService.activeInstance
    if (svc != null && svc.isPlaybackActiveOrLoaded()) {
      svc.handleBroadcastAction(Intent(VesperMediaService.ACTION_PLAY_PAUSE))
      val tile = qsTile
      if (tile != null) {
        val current = VesperTilePrefs.read(this)
        tile.state = if (current.isPlaying) Tile.STATE_INACTIVE else Tile.STATE_ACTIVE
        tile.updateTile()
      }
      return
    }

    val openIntent = Intent(this, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra("vesper_pending_widget_action", VesperMediaService.ACTION_PLAY_PAUSE)
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        val pi = PendingIntent.getActivity(
          this,
          202,
          openIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        startActivityAndCollapse(pi)
      } else {
        @Suppress("DEPRECATION")
        startActivityAndCollapse(openIntent)
      }
    } catch (_: Exception) {
    }
  }

  private fun refreshTile() {
    val tile = qsTile ?: return
    val state = VesperTilePrefs.read(this)
    tile.icon = Icon.createWithResource(this, R.drawable.ic_notification_music)
    tile.state = if (state.isPlaying) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE

    val hasLiveLyric =
      state.isPlaying && state.liveLyricsEnabled && state.liveLyricLine.isNotBlank()
    val trackTitle = state.trackTitle.ifBlank { getString(R.string.qs_playback_tile_label) }
    val subtitleText = when {
      hasLiveLyric -> "♪ ${state.liveLyricLine}"
      state.trackTitle.isNotBlank() ->
        state.artist.ifBlank { if (state.isPlaying) "Playing" else "Paused" }
      else -> getString(R.string.widget_idle_title)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      tile.label = trackTitle
      tile.subtitle = subtitleText
    } else {
      tile.label = if (hasLiveLyric) "♪ ${state.liveLyricLine}" else trackTitle
    }
    tile.updateTile()
  }
}

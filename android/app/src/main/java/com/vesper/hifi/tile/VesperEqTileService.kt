package com.vesper.hifi.tile

import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.vesper.hifi.R
import com.vesper.hifi.media.VesperMediaService

/**
 * Quick Settings Tile for cycling EQ presets (or viewing Pure Bit-Perfect state).
 */
class VesperEqTileService : TileService() {

  override fun onStartListening() {
    super.onStartListening()
    refreshTile()
  }

  override fun onClick() {
    super.onClick()
    val svc = VesperMediaService.activeInstance
    if (svc != null) {
      svc.handleBroadcastAction(Intent(VesperMediaService.ACTION_CYCLE_EQ_PRESET))
    } else {
      VesperTilePrefs.cycleNextPreset(this)
    }
    refreshTile()
  }

  private fun refreshTile() {
    val tile = qsTile ?: return
    val state = VesperTilePrefs.read(this)
    tile.icon = Icon.createWithResource(this, R.drawable.ic_qs_eq)
    tile.state = if (state.pureMode) Tile.STATE_INACTIVE else Tile.STATE_ACTIVE
    val presetLabel = if (state.pureMode) {
      "Pure Bit-Perfect"
    } else {
      state.activeEqPresetName.ifBlank { "Custom EQ" }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      tile.label = getString(R.string.qs_eq_tile_label)
      tile.subtitle = presetLabel
    } else {
      tile.label = if (state.pureMode) "EQ: Pure" else "EQ: $presetLabel"
    }
    tile.updateTile()
  }
}

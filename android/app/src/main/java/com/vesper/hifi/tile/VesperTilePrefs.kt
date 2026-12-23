package com.vesper.hifi.tile

import android.content.ComponentName
import android.content.Context
import android.service.quicksettings.TileService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Shared state persisted cleanly between Web/Service playback and Android Quick Settings Tiles.
 */
object VesperTilePrefs {
  private const val PREFS_NAME = "vesper_tile_state"
  private const val KEY_TRACK_TITLE = "track_title"
  private const val KEY_ARTIST = "artist"
  private const val KEY_LIVE_LYRIC_LINE = "live_lyric_line"
  private const val KEY_LIVE_LYRICS_ENABLED = "live_lyrics_enabled"
  private const val KEY_IS_PLAYING = "is_playing"
  private const val KEY_PURE_MODE = "pure_mode"
  private const val KEY_ACTIVE_EQ_ID = "active_eq_id"
  private const val KEY_ACTIVE_EQ_NAME = "active_eq_name"
  private const val KEY_EQ_PRESETS_JSON = "eq_presets_json"

  data class TileState(
    val trackTitle: String,
    val artist: String,
    val liveLyricLine: String,
    val liveLyricsEnabled: Boolean,
    val isPlaying: Boolean,
    val pureMode: Boolean,
    val activeEqPresetId: String,
    val activeEqPresetName: String,
    val eqPresetsJson: String
  )

  data class CycledPreset(
    val id: String,
    val name: String,
    val gains: DoubleArray
  )

  fun read(context: Context): TileState {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    return TileState(
      trackTitle = prefs.getString(KEY_TRACK_TITLE, "") ?: "",
      artist = prefs.getString(KEY_ARTIST, "") ?: "",
      liveLyricLine = prefs.getString(KEY_LIVE_LYRIC_LINE, "") ?: "",
      liveLyricsEnabled = prefs.getBoolean(KEY_LIVE_LYRICS_ENABLED, true),
      isPlaying = prefs.getBoolean(KEY_IS_PLAYING, false),
      pureMode = prefs.getBoolean(KEY_PURE_MODE, true),
      activeEqPresetId = prefs.getString(KEY_ACTIVE_EQ_ID, "flat") ?: "flat",
      activeEqPresetName = prefs.getString(KEY_ACTIVE_EQ_NAME, "Flat Reference") ?: "Flat Reference",
      eqPresetsJson = prefs.getString(KEY_EQ_PRESETS_JSON, "[]") ?: "[]"
    )
  }

  fun updateFromJson(context: Context, payload: JSONObject) {
    val editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
    if (payload.has("title")) {
      editor.putString(KEY_TRACK_TITLE, payload.optString("title", ""))
    }
    if (payload.has("artist")) {
      editor.putString(KEY_ARTIST, payload.optString("artist", ""))
    }
    if (payload.has("liveLyricLine")) {
      editor.putString(KEY_LIVE_LYRIC_LINE, payload.optString("liveLyricLine", "").trim())
    }
    if (payload.has("liveLyricsEnabled")) {
      editor.putBoolean(KEY_LIVE_LYRICS_ENABLED, payload.optBoolean("liveLyricsEnabled", true))
    }
    if (payload.has("isPlaying")) {
      editor.putBoolean(KEY_IS_PLAYING, payload.optBoolean("isPlaying", false))
    }
    if (payload.has("pureMode")) {
      editor.putBoolean(KEY_PURE_MODE, payload.optBoolean("pureMode", true))
    }
    if (payload.has("activeEqPresetId")) {
      editor.putString(KEY_ACTIVE_EQ_ID, payload.optString("activeEqPresetId", "flat"))
    }
    if (payload.has("activeEqPresetName")) {
      editor.putString(KEY_ACTIVE_EQ_NAME, payload.optString("activeEqPresetName", "Flat Reference"))
    }
    if (payload.has("eqPresetsJson")) {
      val raw = payload.optString("eqPresetsJson", "")
      if (raw.startsWith("[")) {
        editor.putString(KEY_EQ_PRESETS_JSON, raw)
      }
    }
    editor.apply()
  }

  fun updatePlayingState(context: Context, title: String, artist: String, isPlaying: Boolean) {
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
      .putString(KEY_TRACK_TITLE, title)
      .putString(KEY_ARTIST, artist)
      .putBoolean(KEY_IS_PLAYING, isPlaying)
      .apply()
  }

  fun cycleNextPreset(context: Context): CycledPreset? {
    val state = read(context)
    val parsed = try {
      val arr = JSONArray(state.eqPresetsJson)
      if (arr.length() > 0) arr else defaultFallbackPresets()
    } catch (_: Exception) {
      defaultFallbackPresets()
    }
    if (parsed.length() == 0) return null

    var curIdx = -1
    for (i in 0 until parsed.length()) {
      val item = parsed.optJSONObject(i) ?: continue
      if (item.optString("id") == state.activeEqPresetId) {
        curIdx = i
        break
      }
    }
    val nextIdx = (curIdx + 1) % parsed.length()
    val chosen = parsed.optJSONObject(nextIdx) ?: return null
    val nextId = chosen.optString("id", "flat")
    val nextName = chosen.optString("name", "Custom EQ")
    val gainsArr = chosen.optJSONArray("gains")
    val gains = DoubleArray(10) { idx ->
      gainsArr?.optDouble(idx, 0.0) ?: 0.0
    }

    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
      .putBoolean(KEY_PURE_MODE, false)
      .putString(KEY_ACTIVE_EQ_ID, nextId)
      .putString(KEY_ACTIVE_EQ_NAME, nextName)
      .apply()

    requestTilesRefresh(context)
    return CycledPreset(id = nextId, name = nextName, gains = gains)
  }

  fun requestTilesRefresh(context: Context) {
    try {
      TileService.requestListeningState(
        context,
        ComponentName(context, VesperEqTileService::class.java)
      )
    } catch (_: Exception) {
    }
    try {
      TileService.requestListeningState(
        context,
        ComponentName(context, VesperPlaybackTileService::class.java)
      )
    } catch (_: Exception) {
    }
  }

  private fun defaultFallbackPresets(): JSONArray {
    val arr = JSONArray()
    arr.put(
      JSONObject()
        .put("id", "flat")
        .put("name", "Flat Reference")
        .put("gains", JSONArray(listOf(0, 0, 0, 0, 0, 0, 0, 0, 0, 0)))
    )
    arr.put(
      JSONObject()
        .put("id", "warm-hifi")
        .put("name", "Warm Hi-Fi")
        .put("gains", JSONArray(listOf(2.5, 2.0, 1.5, 0.5, 0.0, 0.0, 0.5, 1.0, 0.5, 0.0)))
    )
    arr.put(
      JSONObject()
        .put("id", "vocal-clarity")
        .put("name", "Vocal Clarity")
        .put("gains", JSONArray(listOf(-1.0, -0.5, 0.0, 0.5, 1.5, 2.5, 2.0, 1.0, 0.5, 0.0)))
    )
    arr.put(
      JSONObject()
        .put("id", "bass-punch")
        .put("name", "Sub Bass")
        .put("gains", JSONArray(listOf(4.0, 3.0, 1.5, 0.5, 0.0, 0.0, 0.5, 1.0, 1.0, 0.5)))
    )
    return arr
  }
}

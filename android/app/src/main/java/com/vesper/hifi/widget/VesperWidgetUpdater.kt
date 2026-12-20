package com.vesper.hifi.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.widget.RemoteViews
import com.vesper.hifi.MainActivity
import com.vesper.hifi.R
import com.vesper.hifi.media.VesperMediaButtonReceiver
import com.vesper.hifi.media.VesperMediaService
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import kotlin.math.abs

object VesperWidgetUpdater {
  private val widgetProgressExecutor = Executors.newSingleThreadExecutor()
  private const val PREFS_NAME = "vesper_widget_state"
  private const val KEY_TITLE = "title"
  private const val KEY_ARTIST = "artist"
  private const val KEY_ALBUM = "album"
  private const val KEY_SPEC = "spec"
  private const val KEY_PLAYING = "playing"
  private const val KEY_DURATION_MS = "durationMs"
  private const val KEY_POSITION_MS = "positionMs"
  private const val ART_CACHE_FILE = "widget_art_cache.jpg"

  @Volatile private var lastArtCacheKey: String = ""
  @Volatile private var lastPushedProgressSec: Long = -1L

  fun updateFromPlayback(
    context: Context,
    title: String,
    artist: String,
    album: String,
    specLine: String,
    isPlaying: Boolean,
    durationMs: Long,
    positionMs: Long,
    artwork: Bitmap?,
    forceArtSave: Boolean = false
  ) {
    try {
      val appCtx = context.applicationContext
      val safeDur = durationMs.coerceAtLeast(0L)
      val safePos = positionMs.coerceIn(0L, if (safeDur > 0L) safeDur else Long.MAX_VALUE)

      val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit()
        .putString(KEY_TITLE, title)
        .putString(KEY_ARTIST, artist)
        .putString(KEY_ALBUM, album)
        .putString(KEY_SPEC, specLine)
        .putBoolean(KEY_PLAYING, isPlaying)
        .putLong(KEY_DURATION_MS, safeDur)
        .putLong(KEY_POSITION_MS, safePos)
        .apply()

      if (artwork != null && !artwork.isRecycled) {
        // Content/generation fingerprint avoids identityHashCode collisions on GC'd bitmaps
        val cacheKey = "${title}|${artist}|${artwork.width}x${artwork.height}|${artwork.generationId}"
        if (forceArtSave || cacheKey != lastArtCacheKey) {
          saveCachedArt(appCtx, artwork)
          lastArtCacheKey = cacheKey
        }
      }

      val loadedCached = if (artwork == null || artwork.isRecycled) loadCachedArt(appCtx) else null
      val renderArt = if (artwork != null && !artwork.isRecycled) artwork else loadedCached

      lastPushedProgressSec = safePos / 1000L
      try {
        pushToAllWidgets(
          appCtx,
          title = title,
          artist = artist,
          album = album,
          specLine = specLine,
          isPlaying = isPlaying,
          durationMs = safeDur,
          positionMs = safePos,
          artwork = renderArt
        )
      } finally {
        if (loadedCached != null && !loadedCached.isRecycled) {
          loadedCached.recycle()
        }
      }
    } catch (_: Exception) {
    }
  }

  fun updateProgressOnly(context: Context, positionMs: Long, durationMs: Long, isPlaying: Boolean) {
    val safeDur = durationMs.coerceAtLeast(0L)
    val safePos = positionMs.coerceIn(0L, if (safeDur > 0L) safeDur else Long.MAX_VALUE)
    val sec = safePos / 1000L
    if (abs(sec - lastPushedProgressSec) < 2L) return
    lastPushedProgressSec = sec
    val appCtx = context.applicationContext
    widgetProgressExecutor.execute {
      try {
        val mgr = AppWidgetManager.getInstance(appCtx)
        val cardIds = mgr.getAppWidgetIds(ComponentName(appCtx, VesperCardWidgetProvider::class.java))
        val deckIds = mgr.getAppWidgetIds(ComponentName(appCtx, VesperStudioDeckWidgetProvider::class.java))
        if (cardIds.isEmpty() && deckIds.isEmpty()) return@execute

        val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
          .putLong(KEY_POSITION_MS, safePos)
          .putLong(KEY_DURATION_MS, safeDur)
          .putBoolean(KEY_PLAYING, isPlaying)
          .apply()

        val progress = computeProgress(safePos, safeDur)
        val playIcon = if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play

        if (cardIds.isNotEmpty()) {
          val views = RemoteViews(appCtx.packageName, R.layout.widget_vesper_card)
          views.setProgressBar(R.id.widget_card_progress, 1000, progress, false)
          views.setTextViewText(R.id.widget_card_time, formatTimeLabel(safePos, safeDur))
          views.setImageViewResource(R.id.widget_card_play_pause, playIcon)
          mgr.partiallyUpdateAppWidget(cardIds, views)
        }

        if (deckIds.isNotEmpty()) {
          val views = RemoteViews(appCtx.packageName, R.layout.widget_vesper_deck)
          views.setProgressBar(R.id.widget_deck_progress, 1000, progress, false)
          views.setTextViewText(R.id.widget_deck_time_cur, formatClock(safePos))
          views.setTextViewText(R.id.widget_deck_time_dur, formatClock(safeDur))
          views.setImageViewResource(R.id.widget_deck_play_pause, playIcon)
          mgr.partiallyUpdateAppWidget(deckIds, views)
        }
      } catch (_: Exception) {
      }
    }
  }

  fun refreshAll(context: Context) {
    try {
      val appCtx = context.applicationContext
      val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val title = prefs.getString(KEY_TITLE, null).orEmpty().ifBlank { appCtx.getString(R.string.widget_idle_title) }
      val artist = prefs.getString(KEY_ARTIST, null).orEmpty().ifBlank { appCtx.getString(R.string.widget_idle_subtitle) }
      val album = prefs.getString(KEY_ALBUM, null).orEmpty()
      val specLine = prefs.getString(KEY_SPEC, null).orEmpty()
      val isPlaying = prefs.getBoolean(KEY_PLAYING, false)
      val durationMs = prefs.getLong(KEY_DURATION_MS, 0L).coerceAtLeast(0L)
      val positionMs = prefs.getLong(KEY_POSITION_MS, 0L).coerceAtLeast(0L)
      val cached = loadCachedArt(appCtx)
      try {
        pushToAllWidgets(
          appCtx,
          title = title,
          artist = artist,
          album = album,
          specLine = specLine,
          isPlaying = isPlaying,
          durationMs = durationMs,
          positionMs = positionMs,
          artwork = cached
        )
      } finally {
        if (cached != null && !cached.isRecycled) {
          cached.recycle()
        }
      }
    } catch (_: Exception) {
    }
  }

  private fun pushToAllWidgets(
    context: Context,
    title: String,
    artist: String,
    album: String,
    specLine: String,
    isPlaying: Boolean,
    durationMs: Long,
    positionMs: Long,
    artwork: Bitmap?
  ) {
    val mgr = AppWidgetManager.getInstance(context)
    val compactIds = mgr.getAppWidgetIds(ComponentName(context, VesperCompactWidgetProvider::class.java))
    val cardIds = mgr.getAppWidgetIds(ComponentName(context, VesperCardWidgetProvider::class.java))
    val pillIds = mgr.getAppWidgetIds(ComponentName(context, VesperMiniPillWidgetProvider::class.java))
    val squareIds = mgr.getAppWidgetIds(ComponentName(context, VesperSquareCoverWidgetProvider::class.java))
    val deckIds = mgr.getAppWidgetIds(ComponentName(context, VesperStudioDeckWidgetProvider::class.java))
    if (compactIds.isEmpty() && cardIds.isEmpty() && pillIds.isEmpty() && squareIds.isEmpty() && deckIds.isEmpty()) {
      return
    }

    val safeArt = artwork?.takeIf { !it.isRecycled }
    val needSmall = compactIds.isNotEmpty() || pillIds.isNotEmpty()
    val needMedium = cardIds.isNotEmpty()
    val needLarge = squareIds.isNotEmpty() || deckIds.isNotEmpty()

    // Lean IPC bitmap dimensions prevent RemoteViews TransactionTooLargeException
    val roundedSmall = if (needSmall && safeArt != null) createRoundedArt(safeArt, 112, 22f) else null
    val roundedMedium = if (needMedium && safeArt != null) createRoundedArt(safeArt, 180, 28f) else null
    val roundedLarge = if (needLarge && safeArt != null) createRoundedArt(safeArt, 260, 44f) else null

    val openPi = openAppPendingIntent(context)
    val prevPi = actionPendingIntent(context, VesperMediaService.ACTION_PREV, 301)
    val playPausePi = actionPendingIntent(context, VesperMediaService.ACTION_PLAY_PAUSE, 302)
    val nextPi = actionPendingIntent(context, VesperMediaService.ACTION_NEXT, 303)
    val playIcon = if (isPlaying) R.drawable.ic_widget_pause else R.drawable.ic_widget_play

    val safeTitle = title.ifBlank { context.getString(R.string.widget_idle_title) }
    val safeArtist = artist.ifBlank { context.getString(R.string.widget_idle_subtitle) }
    val cleanSpec = specLine.ifBlank { context.getString(R.string.app_name) }
    val subLine = when {
      artist.isNotBlank() && album.isNotBlank() && !artist.equals(album, ignoreCase = true) -> "$artist · $album"
      artist.isNotBlank() -> artist
      album.isNotBlank() -> album
      else -> context.getString(R.string.widget_idle_subtitle)
    }
    val progress = computeProgress(positionMs, durationMs)

    if (compactIds.isNotEmpty()) {
      val views = RemoteViews(context.packageName, R.layout.widget_vesper_compact)
      views.setTextViewText(R.id.widget_compact_title, safeTitle)
      views.setTextViewText(R.id.widget_compact_artist, safeArtist)
      views.setImageViewResource(R.id.widget_compact_play_pause, playIcon)
      if (roundedSmall != null) {
        views.setImageViewBitmap(R.id.widget_compact_art, roundedSmall)
      } else {
        views.setImageViewResource(R.id.widget_compact_art, R.drawable.ic_notification_music)
      }
      views.setOnClickPendingIntent(R.id.widget_compact_root, openPi)
      views.setOnClickPendingIntent(R.id.widget_compact_art, openPi)
      views.setOnClickPendingIntent(R.id.widget_compact_text_area, openPi)
      views.setOnClickPendingIntent(R.id.widget_compact_prev, prevPi)
      views.setOnClickPendingIntent(R.id.widget_compact_play_pause, playPausePi)
      views.setOnClickPendingIntent(R.id.widget_compact_next, nextPi)
      mgr.updateAppWidget(compactIds, views)
    }

    if (pillIds.isNotEmpty()) {
      val views = RemoteViews(context.packageName, R.layout.widget_vesper_pill)
      views.setTextViewText(R.id.widget_pill_title, safeTitle)
      views.setTextViewText(R.id.widget_pill_artist, safeArtist)
      views.setImageViewResource(R.id.widget_pill_play_pause, playIcon)
      if (roundedSmall != null) {
        views.setImageViewBitmap(R.id.widget_pill_art, roundedSmall)
      } else {
        views.setImageViewResource(R.id.widget_pill_art, R.drawable.ic_notification_music)
      }
      views.setOnClickPendingIntent(R.id.widget_pill_root, openPi)
      views.setOnClickPendingIntent(R.id.widget_pill_art, openPi)
      views.setOnClickPendingIntent(R.id.widget_pill_text_area, openPi)
      views.setOnClickPendingIntent(R.id.widget_pill_play_pause, playPausePi)
      mgr.updateAppWidget(pillIds, views)
    }

    if (cardIds.isNotEmpty()) {
      val views = RemoteViews(context.packageName, R.layout.widget_vesper_card)
      views.setTextViewText(R.id.widget_card_spec, cleanSpec)
      views.setTextViewText(R.id.widget_card_title, safeTitle)
      views.setTextViewText(R.id.widget_card_artist, subLine)
      views.setProgressBar(R.id.widget_card_progress, 1000, progress, false)
      views.setTextViewText(R.id.widget_card_time, formatTimeLabel(positionMs, durationMs))
      views.setImageViewResource(R.id.widget_card_play_pause, playIcon)
      if (roundedMedium != null) {
        views.setImageViewBitmap(R.id.widget_card_art, roundedMedium)
      } else {
        views.setImageViewResource(R.id.widget_card_art, R.drawable.ic_notification_music)
      }
      views.setOnClickPendingIntent(R.id.widget_card_root, openPi)
      views.setOnClickPendingIntent(R.id.widget_card_art, openPi)
      views.setOnClickPendingIntent(R.id.widget_card_text_area, openPi)
      views.setOnClickPendingIntent(R.id.widget_card_prev, prevPi)
      views.setOnClickPendingIntent(R.id.widget_card_play_pause, playPausePi)
      views.setOnClickPendingIntent(R.id.widget_card_next, nextPi)
      mgr.updateAppWidget(cardIds, views)
    }

    if (squareIds.isNotEmpty()) {
      val views = RemoteViews(context.packageName, R.layout.widget_vesper_square)
      views.setTextViewText(R.id.widget_square_title, safeTitle)
      views.setTextViewText(R.id.widget_square_artist, safeArtist)
      views.setImageViewResource(R.id.widget_square_play_pause, playIcon)
      if (roundedLarge != null) {
        views.setImageViewBitmap(R.id.widget_square_art, roundedLarge)
      } else {
        views.setImageViewResource(R.id.widget_square_art, R.drawable.ic_notification_music)
      }
      views.setOnClickPendingIntent(R.id.widget_square_root, openPi)
      views.setOnClickPendingIntent(R.id.widget_square_art, openPi)
      views.setOnClickPendingIntent(R.id.widget_square_text_area, openPi)
      views.setOnClickPendingIntent(R.id.widget_square_play_pause, playPausePi)
      mgr.updateAppWidget(squareIds, views)
    }

    if (deckIds.isNotEmpty()) {
      val views = RemoteViews(context.packageName, R.layout.widget_vesper_deck)
      views.setTextViewText(R.id.widget_deck_spec, cleanSpec)
      views.setTextViewText(R.id.widget_deck_title, safeTitle)
      views.setTextViewText(R.id.widget_deck_artist, subLine)
      views.setProgressBar(R.id.widget_deck_progress, 1000, progress, false)
      views.setTextViewText(R.id.widget_deck_time_cur, formatClock(positionMs))
      views.setTextViewText(R.id.widget_deck_time_dur, formatClock(durationMs))
      views.setImageViewResource(R.id.widget_deck_play_pause, playIcon)
      if (roundedLarge != null) {
        views.setImageViewBitmap(R.id.widget_deck_art, roundedLarge)
      } else {
        views.setImageViewResource(R.id.widget_deck_art, R.drawable.ic_notification_music)
      }
      views.setOnClickPendingIntent(R.id.widget_deck_root, openPi)
      views.setOnClickPendingIntent(R.id.widget_deck_art, openPi)
      views.setOnClickPendingIntent(R.id.widget_deck_text_area, openPi)
      views.setOnClickPendingIntent(R.id.widget_deck_prev, prevPi)
      views.setOnClickPendingIntent(R.id.widget_deck_play_pause, playPausePi)
      views.setOnClickPendingIntent(R.id.widget_deck_next, nextPi)
      mgr.updateAppWidget(deckIds, views)
    }
  }

  private fun computeProgress(positionMs: Long, durationMs: Long): Int {
    if (durationMs <= 0L) return 0
    return ((positionMs.toDouble() / durationMs.toDouble()) * 1000.0).toInt().coerceIn(0, 1000)
  }

  private fun formatClock(ms: Long): String {
    val sec = (ms / 1000L).coerceAtLeast(0L)
    return "${sec / 60L}:${(sec % 60L).toString().padStart(2, '0')}"
  }

  private fun formatTimeLabel(positionMs: Long, durationMs: Long): String {
    val curStr = formatClock(positionMs)
    if (durationMs <= 0L) return curStr
    return "$curStr / ${formatClock(durationMs)}"
  }

  private fun openAppPendingIntent(context: Context): PendingIntent {
    val intent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    return PendingIntent.getActivity(
      context,
      300,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun actionPendingIntent(context: Context, action: String, reqCode: Int): PendingIntent {
    val intent = Intent(context, VesperMediaButtonReceiver::class.java).apply {
      this.action = action
    }
    return PendingIntent.getBroadcast(
      context,
      reqCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun saveCachedArt(context: Context, src: Bitmap) {
    try {
      val scaled = createSquareCenterCrop(src, 280)
      val outFile = File(context.cacheDir, ART_CACHE_FILE)
      FileOutputStream(outFile).use { fos ->
        scaled.compress(Bitmap.CompressFormat.JPEG, 86, fos)
      }
      if (scaled !== src && !scaled.isRecycled) scaled.recycle()
    } catch (_: Exception) {
    }
  }

  private fun loadCachedArt(context: Context): Bitmap? {
    return try {
      val file = File(context.cacheDir, ART_CACHE_FILE)
      if (!file.exists()) return null
      BitmapFactory.decodeFile(file.absolutePath)
    } catch (_: Exception) {
      null
    }
  }

  private fun createSquareCenterCrop(src: Bitmap, sizePx: Int): Bitmap {
    val w = src.width
    val h = src.height
    if (w <= 0 || h <= 0) return src
    val minSide = minOf(w, h)
    val x = (w - minSide) / 2
    val y = (h - minSide) / 2
    val cropped = Bitmap.createBitmap(src, x, y, minSide, minSide)
    return if (minSide != sizePx) {
      Bitmap.createScaledBitmap(cropped, sizePx, sizePx, true).also {
        if (cropped !== src && cropped !== it && !cropped.isRecycled) cropped.recycle()
      }
    } else {
      cropped
    }
  }

  private fun createRoundedArt(src: Bitmap, sizePx: Int, radiusPx: Float): Bitmap {
    val square = createSquareCenterCrop(src, sizePx)
    val out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(out)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      shader = BitmapShader(square, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
    }
    val rect = RectF(0f, 0f, sizePx.toFloat(), sizePx.toFloat())
    canvas.drawRoundRect(rect, radiusPx, radiusPx, paint)
    if (square !== src && !square.isRecycled) square.recycle()
    return out
  }
}

package com.vesper.hifi.lock

import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent

/**
 * Privacy-minimal Accessibility Service strictly used to invoke
 * GLOBAL_ACTION_LOCK_SCREEN (Android 9+ / API 28+).
 *
 * Unlike DevicePolicyManager.lockNow(), which forces Android Strong Auth
 * (disabling Fingerprint and Face Unlock until PIN/password is entered),
 * GLOBAL_ACTION_LOCK_SCREEN behaves identically to pressing the physical
 * Power button — keeping Fingerprint, Face Unlock, and Smart Lock working 100%.
 *
 * Zero window content is ever inspected or read (canRetrieveWindowContent=false).
 */
class VesperScreenLockAccessibilityService : AccessibilityService() {

  override fun onServiceConnected() {
    super.onServiceConnected()
    activeInstance = this
    maybePerformPendingLock()
  }

  override fun onRebind(intent: android.content.Intent?) {
    super.onRebind(intent)
    activeInstance = this
    maybePerformPendingLock()
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    // Intentionally unused: this service never reads screen events or content.
  }

  override fun onInterrupt() {
    // Intentionally unused.
  }

  override fun onUnbind(intent: android.content.Intent?): Boolean {
    activeInstance = null
    // Return true so Android invokes onRebind() if the system reattaches the service.
    return true
  }

  override fun onDestroy() {
    activeInstance = null
    super.onDestroy()
  }

  private fun maybePerformPendingLock() {
    val deadline = pendingLockDeadlineMs
    if (deadline <= 0L) return
    pendingLockDeadlineMs = 0L
    if (System.currentTimeMillis() > deadline) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      try {
        performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
      } catch (_: Exception) {
      }
    }
  }

  companion object {
    @Volatile
    private var activeInstance: VesperScreenLockAccessibilityService? = null

    @Volatile
    private var pendingLockDeadlineMs: Long = 0L

    fun requestPendingLock(windowMs: Long = 3500L) {
      pendingLockDeadlineMs = System.currentTimeMillis() + windowMs.coerceIn(500L, 10000L)
    }

    fun cancelPendingLock() {
      pendingLockDeadlineMs = 0L
    }

    fun isServiceEnabled(context: Context): Boolean {
      if (activeInstance != null) return true
      return try {
        val masterEnabled = Settings.Secure.getInt(
          context.contentResolver,
          Settings.Secure.ACCESSIBILITY_ENABLED,
          1
        )
        if (masterEnabled == 0) return false
        val enabled = Settings.Secure.getString(
          context.contentResolver,
          Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        val target = ComponentName(context, VesperScreenLockAccessibilityService::class.java)
        val flatFull = target.flattenToString()
        val flatShort = target.flattenToShortString()
        enabled.split(':').any { entry ->
          entry.equals(flatFull, ignoreCase = true) || entry.equals(flatShort, ignoreCase = true)
        }
      } catch (_: Exception) {
        false
      }
    }

    fun canPerformFingerprintSafeLock(): Boolean {
      return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && activeInstance != null
    }

    /**
     * Returns true when Accessibility is already toggled ON in Android Settings
     * but the OS temporarily unbound the service process (e.g. after backgrounding).
     */
    fun isReconnecting(context: Context): Boolean {
      return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
        activeInstance == null &&
        isServiceEnabled(context)
    }

    /**
     * Locks the screen natively (Power-button equivalent) so Fingerprint/Face unlock remains active.
     */
    fun lockScreenNow(): Boolean {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return false
      val svc = activeInstance ?: return false
      pendingLockDeadlineMs = 0L
      return try {
        svc.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN)
      } catch (_: Exception) {
        false
      }
    }
  }
}

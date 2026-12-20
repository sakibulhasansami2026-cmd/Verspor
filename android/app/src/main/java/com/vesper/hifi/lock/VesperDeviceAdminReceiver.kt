package com.vesper.hifi.lock

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent

/**
 * Minimal Device Administrator receiver strictly scoped to <force-lock />
 * so Pocket Touch Guard can lock the device screen directly via DevicePolicyManager.lockNow().
 * Note: Android OS enforces Strong Auth (PIN/pattern/password) instead of fingerprint/face
 * unlock after any Device Admin lockNow() call.
 */
class VesperDeviceAdminReceiver : DeviceAdminReceiver() {
  override fun onEnabled(context: Context, intent: Intent) {
    super.onEnabled(context, intent)
  }

  override fun onDisableRequested(context: Context, intent: Intent): CharSequence {
    return "Disabling Screen Lock Admin will stop Pocket Touch Guard from locking the screen immediately."
  }

  override fun onDisabled(context: Context, intent: Intent) {
    super.onDisabled(context, intent)
  }
}

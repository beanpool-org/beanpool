package org.beanpool.plainlocation

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The phone's position from Android's own LocationManager, for a phone without Google Play services (index.ts).
 *
 * expo-location on Android reads every position through Google's fused provider (FusedLocationProviderClient, from
 * play-services-location): getCurrentPositionAsync, getLastKnownPositionAsync and watchPositionAsync alike. Without Play
 * services (GrapheneOS without sandboxed Play, an AOSP emulator) each one fails or answers nothing, though the phone's GPS,
 * network and fused providers work (walk, 27 Nov 2026). This reads those providers directly. It never asks for a
 * permission: the app asks at the tap, through expo-location, before it calls this; without one it answers null.
 */
@Suppress("DEPRECATION")
class PlainLocationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BeanPoolPlainLocation")

    // The newest position any provider this app may read still holds, or null.
    AsyncFunction("lastKnown") {
      val manager = manager()
      val newest = if (manager == null) null else providers(manager, true)
        .mapNotNull { name ->
          try {
            manager.getLastKnownLocation(name)
          } catch (e: Exception) {
            null
          }
        }
        .maxByOrNull { it.time }
      newest?.let { toResult(it) }
    }

    // One fresh position from the first provider that gives one, or null once `timeoutMs` has passed.
    AsyncFunction("current") { timeoutMs: Int, promise: Promise ->
      val manager = manager()
      val names = if (manager == null) emptyList() else providers(manager, false)
      if (manager == null || names.isEmpty()) {
        promise.resolve(null)
        return@AsyncFunction
      }
      val main = Handler(Looper.getMainLooper())
      val done = AtomicBoolean(false)
      lateinit var listener: LocationListener
      val finish: (Location?) -> Unit = { location ->
        if (done.compareAndSet(false, true)) {
          main.removeCallbacksAndMessages(null)
          try {
            manager.removeUpdates(listener)
          } catch (e: Exception) {
            // Nothing is left asked for.
          }
          promise.resolve(location?.let { toResult(it) })
        }
      }
      listener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
          finish(location)
        }

        override fun onProviderEnabled(provider: String) {}

        override fun onProviderDisabled(provider: String) {}

        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
      }
      var asked = 0
      for (name in names) {
        try {
          manager.requestLocationUpdates(name, 0L, 0f, listener, Looper.getMainLooper())
          asked++
        } catch (e: Exception) {
          // That provider refused; the others may still answer.
        }
      }
      if (asked == 0) {
        finish(null)
        return@AsyncFunction
      }
      main.postDelayed({ finish(null) }, timeoutMs.toLong().coerceIn(1_000L, 60_000L))
    }
  }

  private fun context(): Context? = appContext.reactContext

  private fun manager(): LocationManager? = context()?.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

  private fun granted(permission: String): Boolean {
    val context = context() ?: return false
    return ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED
  }

  /** The switched-on providers this app may read: GPS and the passive one only with a precise grant, the rest with either. */
  private fun providers(manager: LocationManager, includePassive: Boolean): List<String> {
    val fine = granted(Manifest.permission.ACCESS_FINE_LOCATION)
    val coarse = fine || granted(Manifest.permission.ACCESS_COARSE_LOCATION)
    if (!coarse) return emptyList()
    return manager.getProviders(true).filter { name ->
      when (name) {
        LocationManager.GPS_PROVIDER -> fine
        LocationManager.PASSIVE_PROVIDER -> includePassive && fine
        else -> true
      }
    }
  }

  private fun toResult(location: Location): Map<String, Double> = mapOf(
    "latitude" to location.latitude,
    "longitude" to location.longitude,
    "accuracy" to location.accuracy.toDouble(),
    "time" to location.time.toDouble()
  )
}

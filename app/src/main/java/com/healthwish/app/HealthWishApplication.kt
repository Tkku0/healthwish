package com.healthwish.app

import android.app.Application
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.initialize

class HealthWishApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        try {
            Firebase.initialize(context = this)
            val factory = if (BuildConfig.DEBUG) {
                DebugAppCheckProviderFactory.getInstance()
            } else {
                PlayIntegrityAppCheckProviderFactory.getInstance()
            }
            Firebase.appCheck.installAppCheckProviderFactory(factory)
            Log.i("HealthWish", "Firebase & App Check initialized (debug=${BuildConfig.DEBUG})")
        } catch (e: Exception) {
            Log.w("HealthWish", "Firebase init warning: ${e.message}")
        }
    }
}

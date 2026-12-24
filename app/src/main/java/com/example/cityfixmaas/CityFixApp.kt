package com.example.cityfixmaas

import com.example.cityfixmaas.push.PushRegistration
import android.app.Application
import com.example.cityfixmaas.di.AppContainer
import com.example.cityfixmaas.di.FakeAppContainer
import com.example.cityfixmaas.di.FirebaseAppContainer
import com.example.cityfixmaas.notifications.TicketWatcher
import com.example.cityfixmaas.worker.TicketCheckWorker
import kotlinx.coroutines.MainScope

class CityFixApp : Application() {
    /** Real Firebase data, or data in memory (demo mode) when the app was built without google-services.json. */
    val container: AppContainer by lazy { if (BuildConfig.USE_FIREBASE) FirebaseAppContainer(this) else FakeAppContainer() }

    /** The automatic close after 5 days and the 24 h reminder (other notifications arrive as push). */
    val watcher by lazy { TicketWatcher(this, container) }

    override fun onCreate() {
        super.onCreate()
        watcher.start(MainScope()) // lives as long as the app process
        if (BuildConfig.USE_FIREBASE) PushRegistration.start(MainScope(), container.auth.session)
        TicketCheckWorker.schedule(this)
    }
}

package com.vaniverify.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.vaniverify.MainActivity
import com.vaniverify.data.PortalController
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class VaniSessionForegroundService : Service() {
    companion object {
        const val CHANNEL_ID = "vaniverify_session"
        const val NOTIF_ID = 3101
        const val ACTION_PAUSE = "com.vaniverify.ACTION_PAUSE"
        const val ACTION_RESUME = "com.vaniverify.ACTION_RESUME"
        const val ACTION_STOP = "com.vaniverify.ACTION_STOP"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var collectorJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val controller = PortalController.get(this)
        when (intent?.action) {
            ACTION_PAUSE -> controller.pauseSession()
            ACTION_RESUME -> controller.resumeSession()
            ACTION_STOP -> {
                controller.stopSession()
                stopSelf()
                return START_NOT_STICKY
            }
        }

        startForeground(NOTIF_ID, buildNotification(controller))
        controller.setServiceActive(true)
        if (collectorJob?.isActive != true) {
            collectorJob = scope.launch {
                controller.uiState.collect { st ->
                    val nm = getSystemService(NotificationManager::class.java)
                    nm?.notify(NOTIF_ID, buildNotification(controller))
                    if (!st.isRunning && st.state in setOf("STOPPED", "COMPLETED")) {
                        stopSelf()
                    }
                }
            }
        }
        return START_NOT_STICKY
    }

    private fun buildNotification(controller: PortalController): Notification {
        val st = controller.uiState.value
        val openIntent = Intent(this, MainActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(this, 0, openIntent, PendingIntent.FLAG_IMMUTABLE)

        val toggleAction = if (st.isPaused) {
            val pi = PendingIntent.getService(
                this,
                1,
                Intent(this, VaniSessionForegroundService::class.java).setAction(ACTION_RESUME),
                PendingIntent.FLAG_IMMUTABLE
            )
            NotificationCompat.Action(android.R.drawable.ic_media_play, "Resume", pi)
        } else {
            val pi = PendingIntent.getService(
                this,
                2,
                Intent(this, VaniSessionForegroundService::class.java).setAction(ACTION_PAUSE),
                PendingIntent.FLAG_IMMUTABLE
            )
            NotificationCompat.Action(android.R.drawable.ic_media_pause, "Pause", pi)
        }

        val stopPi = PendingIntent.getService(
            this,
            3,
            Intent(this, VaniSessionForegroundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE
        )

        val mins = (st.elapsedMs / 60000L)
        val secs = (st.elapsedMs / 1000L) % 60L
        val timeLabel = "%dm %02ds".format(mins, secs)

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("VaniVerify · ${st.state}")
            .setContentText("Records: ${st.processedRecords} · Batches: ${st.confirmedSubmissions} · $timeLabel")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPending)
            .addAction(toggleAction)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPi)
            .build()
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "VaniVerify Active Session",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(ch)
        }
    }

    override fun onDestroy() {
        collectorJob?.cancel()
        PortalController.get(this).setServiceActive(false)
        super.onDestroy()
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        PortalController.get(this).pauseSession()
        stopSelf()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}

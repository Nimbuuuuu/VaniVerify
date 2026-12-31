package com.vaniverify.service

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.vaniverify.data.PortalController

class SessionRecoveryWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        val controller = PortalController.get(applicationContext)
        val cp = controller.prefs.loadCheckpoint() ?: return Result.success()
        if (cp.contains("\"PAUSED\"") || cp.contains("\"STOPPED\"")) {
            return Result.success()
        }
        return if (controller.isNetworkOnline()) Result.success() else Result.retry()
    }
}

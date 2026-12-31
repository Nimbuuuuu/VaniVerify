package com.vaniverify.data

import android.content.Context
import androidx.core.content.edit

enum class ThemeMode { SYSTEM, DARK, LIGHT }

data class UserSettings(
    val batchLimit: Int = 0, // 0 = unlimited
    val maxRetries: Int = 2,
    val autoRecovery: Boolean = true,
    val backgroundOperation: Boolean = true,
    val notificationsEnabled: Boolean = true,
    val themeMode: ThemeMode = ThemeMode.DARK,
    val reducedTransparency: Boolean = false,
    val language: String = "en",
    val onboardingCompleted: Boolean = false
)

class AppPreferences(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("vaniverify_prefs", Context.MODE_PRIVATE)

    fun loadSettings(): UserSettings {
        val themeStr = prefs.getString("theme_mode", ThemeMode.DARK.name) ?: ThemeMode.DARK.name
        val theme = runCatching { ThemeMode.valueOf(themeStr) }.getOrDefault(ThemeMode.DARK)
        return UserSettings(
            batchLimit = prefs.getInt("batch_limit", 0).coerceAtLeast(0),
            maxRetries = prefs.getInt("max_retries", 2).coerceIn(0, 10),
            autoRecovery = prefs.getBoolean("auto_recovery", true),
            backgroundOperation = prefs.getBoolean("background_op", true),
            notificationsEnabled = prefs.getBoolean("notifications", true),
            themeMode = theme,
            reducedTransparency = prefs.getBoolean("reduced_transparency", false),
            language = prefs.getString("language", "en") ?: "en",
            onboardingCompleted = prefs.getBoolean("onboarding_completed", false)
        )
    }

    fun saveSettings(s: UserSettings) {
        prefs.edit {
            putInt("batch_limit", s.batchLimit.coerceAtLeast(0))
            putInt("max_retries", s.maxRetries.coerceIn(0, 10))
            putBoolean("auto_recovery", s.autoRecovery)
            putBoolean("background_op", s.backgroundOperation)
            putBoolean("notifications", s.notificationsEnabled)
            putString("theme_mode", s.themeMode.name)
            putBoolean("reduced_transparency", s.reducedTransparency)
            putString("language", s.language)
            putBoolean("onboarding_completed", s.onboardingCompleted)
        }
    }

    fun saveCheckpoint(json: String?) {
        prefs.edit {
            if (json.isNullOrBlank()) remove("session_checkpoint")
            else putString("session_checkpoint", json)
        }
    }

    fun loadCheckpoint(): String? = prefs.getString("session_checkpoint", null)
}

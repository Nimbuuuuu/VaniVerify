package com.vaniverify

import com.vaniverify.data.UserSettings
import com.vaniverify.updater.AndroidUpdateChecker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AndroidCoreTest {
    @Test
    fun semverComparisonPreventsDowngrades() {
        assertTrue(AndroidUpdateChecker.compareSemver("3.2.0", "3.1.0") > 0)
        assertEquals(0, AndroidUpdateChecker.compareSemver("3.1.0", "v3.1.0"))
        assertTrue(AndroidUpdateChecker.compareSemver("3.0.0", "3.1.0") < 0)
    }

    @Test
    fun defaultSettingsUseFastVerifyLimitsAndDarkVaniGlass() {
        val s = UserSettings()
        assertEquals(0, s.batchLimit)
        assertEquals(2, s.maxRetries)
        assertTrue(s.autoRecovery)
        assertTrue(s.backgroundOperation)
        assertFalse(s.onboardingCompleted)
    }
}

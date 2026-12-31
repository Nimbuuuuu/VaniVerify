package com.vaniverify

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import com.vaniverify.data.PortalController
import com.vaniverify.ui.screens.DashboardScreen
import com.vaniverify.ui.screens.HistoryScreen
import com.vaniverify.ui.screens.OnboardingScreen
import com.vaniverify.ui.screens.PortalScreen
import com.vaniverify.ui.screens.SettingsScreen
import com.vaniverify.ui.theme.LocalVaniTokens
import com.vaniverify.ui.theme.VaniGlassTheme

class MainActivity : ComponentActivity() {
    private val notifLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onStart() {
        super.onStart()
        PortalController.get(this).onAppVisible(true)
    }

    override fun onStop() {
        PortalController.get(this).onAppVisible(false)
        super.onStop()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        val controller = PortalController.get(this)

        setContent {
            val settings by controller.settings.collectAsState()
            val uiState by controller.uiState.collectAsState()
            var tab by remember { mutableIntStateOf(0) }
            var historyList by remember { mutableStateOf(controller.historyDb.listSessions()) }
            LaunchedEffect(uiState.errorCode) {
                if (uiState.errorCode in setOf("PORTAL_LOGIN_REQUIRED", "SESSION_EXPIRED")) tab = 1
            }

            VaniGlassTheme(
                themeMode = settings.themeMode,
                reducedTransparency = settings.reducedTransparency
            ) {
                val t = LocalVaniTokens.current
                Surface(modifier = Modifier.fillMaxSize(), color = t.background) {
                    Box(Modifier.fillMaxSize().background(if (t.isDark && !t.reducedTransparency) Brush.linearGradient(listOf(Color(0xFF163C34), Color(0xFF081513), Color(0xFF102D2A))) else Brush.verticalGradient(listOf(t.background, t.background)))) {
                    if (!settings.onboardingCompleted) {
                        OnboardingScreen(
                            onFinish = {
                                controller.updateSettings(settings.copy(onboardingCompleted = true))
                                tab = 1
                            }
                        )
                    } else {
                        Scaffold(
                            containerColor = Color.Transparent,
                            bottomBar = {
                                NavigationBar(containerColor = t.secondaryBackground) {
                                    NavigationBarItem(
                                        selected = tab == 0,
                                        onClick = { tab = 0 },
                                        icon = { Icon(Icons.Default.Dashboard, contentDescription = "Dashboard") },
                                        label = { Text("Dashboard") }
                                    )
                                    NavigationBarItem(
                                        selected = tab == 1,
                                        onClick = { tab = 1 },
                                        icon = { Icon(Icons.Default.Language, contentDescription = "Portal") },
                                        label = { Text("Portal") }
                                    )
                                    NavigationBarItem(
                                        selected = tab == 2,
                                        onClick = {
                                            historyList = controller.historyDb.listSessions()
                                            tab = 2
                                        },
                                        icon = { Icon(Icons.Default.History, contentDescription = "History") },
                                        label = { Text("History") }
                                    )
                                    NavigationBarItem(
                                        selected = tab == 3,
                                        onClick = { tab = 3 },
                                        icon = { Icon(Icons.Default.Settings, contentDescription = "Settings") },
                                        label = { Text("Settings") }
                                    )
                                }
                            }
                        ) { padding ->
                            Box(modifier = Modifier.padding(padding).fillMaxSize()) {
                                // Keep the same portal view mounted while changing tabs.
                                PortalScreen(controller = controller, uiState = uiState, active = tab == 1)
                                if (tab != 1) Box(Modifier.fillMaxSize().background(if (t.isDark && !t.reducedTransparency) Brush.linearGradient(listOf(Color(0xFF163C34), Color(0xFF081513), Color(0xFF102D2A))) else Brush.verticalGradient(listOf(t.background, t.background)))) {
                                when (tab) {
                                    0 -> DashboardScreen(
                                        uiState = uiState,
                                        onStart = { controller.startSession() },
                                        onPause = { controller.pauseSession() },
                                        onResume = { controller.resumeSession() },
                                        onStop = {
                                            controller.stopSession()
                                            historyList = controller.historyDb.listSessions()
                                        },
                                        onOpenPortal = { tab = 1 }
                                    )
                                    2 -> HistoryScreen(
                                        sessions = historyList,
                                        onClearHistory = {
                                            controller.historyDb.clearAll()
                                            historyList = emptyList()
                                        }
                                    )
                                    3 -> SettingsScreen(
                                        settings = settings,
                                        onUpdateSettings = { controller.updateSettings(it) },
                                        onClearPortalSession = { controller.clearPortalSession() },
                                        onClearHistory = {
                                            controller.historyDb.clearAll()
                                            historyList = emptyList()
                                        },
                                        onReplayOnboarding = {
                                            controller.updateSettings(settings.copy(onboardingCompleted = false))
                                        }
                                    )
                                }
                                }
                            }
                        }
                    }
                    }
                }
            }
        }
    }
}

package com.vaniverify.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vaniverify.BuildConfig
import com.vaniverify.data.ThemeMode
import com.vaniverify.data.UserSettings
import com.vaniverify.ui.components.VaniGlassCard
import com.vaniverify.ui.theme.LocalVaniTokens
import com.vaniverify.updater.AndroidUpdateChecker
import com.vaniverify.updater.AndroidUpdateInfo
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    settings: UserSettings,
    onUpdateSettings: (UserSettings) -> Unit,
    onClearPortalSession: () -> Unit,
    onClearHistory: () -> Unit,
    onReplayOnboarding: () -> Unit
) {
    val t = LocalVaniTokens.current
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var confirmClearSession by remember { mutableStateOf(false) }
    var updateInfo by remember { mutableStateOf<AndroidUpdateInfo?>(null) }
    var checkingUpdate by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("Batch & Recovery", color = t.primaryText, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = if (settings.batchLimit == 0) "" else settings.batchLimit.toString(),
                    onValueChange = { v -> onUpdateSettings(settings.copy(batchLimit = v.toIntOrNull()?.coerceAtLeast(0) ?: 0)) },
                    label = { Text("Batch limit (blank = unlimited)") },
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = settings.maxRetries.toString(),
                    onValueChange = { v -> onUpdateSettings(settings.copy(maxRetries = v.toIntOrNull()?.coerceIn(0, 10) ?: 2)) },
                    label = { Text("Max retries per record") },
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                SettingSwitch("Automatic Recovery", settings.autoRecovery) { onUpdateSettings(settings.copy(autoRecovery = it)) }
                SettingSwitch("Background Foreground Service", settings.backgroundOperation) { onUpdateSettings(settings.copy(backgroundOperation = it)) }
                SettingSwitch("Session Notifications", settings.notificationsEnabled) { onUpdateSettings(settings.copy(notificationsEnabled = it)) }
            }
        }

        item {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("VaniGlass Appearance", color = t.primaryText, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ThemeMode.entries.forEach { m ->
                        OutlinedButton(onClick = { onUpdateSettings(settings.copy(themeMode = m)) }) {
                            Text(if (settings.themeMode == m) "* ${m.name}" else m.name)
                        }
                    }
                }
                SettingSwitch("Reduced Transparency (low-end GPU)", settings.reducedTransparency) {
                    onUpdateSettings(settings.copy(reducedTransparency = it))
                }
            }
        }

        item {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("Updates & Help (v${BuildConfig.VERSION_NAME})", color = t.primaryText, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = !checkingUpdate,
                        onClick = {
                            checkingUpdate = true
                            scope.launch {
                                updateInfo = AndroidUpdateChecker.check(BuildConfig.VERSION_NAME)
                                checkingUpdate = false
                            }
                        }
                    ) { Text(if (checkingUpdate) "Checking..." else "Check Updates") }
                    OutlinedButton(onClick = onReplayOnboarding) { Text("Replay Guide") }
                }

                updateInfo?.let { info ->
                    Spacer(Modifier.height(8.dp))
                    Text(
                        if (info.updateAvailable) "Update v${info.latestVersion} available (${info.apkName})"
                        else info.error ?: "Running latest Android version (v${info.currentVersion})",
                        color = t.secondaryText,
                        fontSize = 12.sp
                    )
                    if (info.updateAvailable && info.apkDownloadUrl != null) {
                        Spacer(Modifier.height(6.dp))
                        OutlinedButton(onClick = {
                            ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(info.apkDownloadUrl)))
                        }) { Text("Download Verified APK") }
                    }
                }
            }
        }

        item {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("Privacy & Data", color = t.primaryText, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Spacer(Modifier.height(4.dp))
                Text(
                    "Zero telemetry, zero ads, no password collection, HTTPS-only portal bridge.",
                    color = t.secondaryText,
                    fontSize = 12.sp
                )
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = { confirmClearSession = true }) { Text("Clear Portal Session") }
                    OutlinedButton(onClick = onClearHistory) { Text("Clear History") }
                }
            }
        }
    }

    if (confirmClearSession) {
        AlertDialog(
            onDismissRequest = { confirmClearSession = false },
            title = { Text("Clear Swecha Portal Session?") },
            text = { Text("You will need to sign into corpus.swecha.org again.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmClearSession = false
                    onClearPortalSession()
                }) { Text("Confirm") }
            },
            dismissButton = { TextButton(onClick = { confirmClearSession = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun SettingSwitch(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    val t = LocalVaniTokens.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = t.primaryText, fontSize = 13.sp)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

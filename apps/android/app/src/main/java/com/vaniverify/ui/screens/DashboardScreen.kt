package com.vaniverify.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vaniverify.data.SessionUiState
import com.vaniverify.ui.components.VaniGlassCard
import com.vaniverify.ui.theme.LocalVaniTokens

@Composable
fun DashboardScreen(
    uiState: SessionUiState,
    onStart: () -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onStop: () -> Unit,
    onOpenPortal: () -> Unit
) {
    val t = LocalVaniTokens.current
    val mins = uiState.elapsedMs / 60000L
    val secs = (uiState.elapsedMs / 1000L) % 60L
    val elapsedStr = "%dm %02ds".format(mins, secs)

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("Session: ${uiState.state}", color = t.primaryAccent, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text(
                            "Health: ${uiState.sessionHealth} · ${if (uiState.networkOnline) "Online" else "Offline"} · ${if (uiState.backgroundActive) "Foreground Service" else "Foreground Only"}",
                            color = t.secondaryText,
                            fontSize = 12.sp
                        )
                    }
                    Icon(
                        imageVector = if (uiState.errorCode == "NONE") Icons.Default.CheckCircle else Icons.Default.Warning,
                        contentDescription = uiState.sessionHealth,
                        tint = if (uiState.errorCode == "NONE") t.primaryAccent else t.warning
                    )
                }

                Spacer(Modifier.height(12.dp))

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    if (!uiState.isRunning) {
                        Button(
                            onClick = onStart,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = t.primaryAccent, contentColor = Color(0xFF042219))
                        ) {
                            Icon(Icons.Default.PlayArrow, contentDescription = null)
                            Text(" Start Fast Verify", fontWeight = FontWeight.Bold)
                        }
                    } else {
                        OutlinedButton(
                            onClick = if (uiState.isPaused) onResume else onPause,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(if (uiState.isPaused) Icons.Default.PlayArrow else Icons.Default.Pause, contentDescription = null)
                            Text(if (uiState.isPaused) " Resume" else " Pause")
                        }
                        Button(
                            onClick = onStop,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(containerColor = t.error, contentColor = Color.Black)
                        ) {
                            Icon(Icons.Default.Stop, contentDescription = null)
                            Text(" Stop", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        if (uiState.errorMessage != null && uiState.errorCode != "NONE") {
            item {
                VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                    Text(uiState.errorCode, color = t.error, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Spacer(Modifier.height(4.dp))
                    Text(uiState.errorMessage, color = t.primaryText, fontSize = 13.sp)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = onOpenPortal) { Text("Open Portal") }
                        OutlinedButton(onClick = onResume) { Text("Retry") }
                    }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
                VaniGlassCard(modifier = Modifier.weight(1f)) {
                    Text("Batch Progress", color = t.secondaryText, fontSize = 11.sp)
                    Text(uiState.currentBatchProgress, color = t.primaryText, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text("Record ${uiState.currentRecordPos}", color = t.secondaryText, fontSize = 11.sp)
                }
                VaniGlassCard(modifier = Modifier.weight(1f)) {
                    Text("Processed / Batches", color = t.secondaryText, fontSize = 11.sp)
                    Text("${uiState.processedRecords} / ${uiState.confirmedSubmissions}", color = t.primaryAccent, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text("Elapsed: $elapsedStr", color = t.secondaryText, fontSize = 11.sp)
                }
            }
        }

        item {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("Fast Verify (Model-Free)", color = t.warning, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                Text(
                    "Fast Verify marks records without analyzing audio. Unverified count: ${uiState.unverifiedFastYes}.",
                    color = t.secondaryText,
                    fontSize = 12.sp
                )
            }
        }

        item {
            Text("Activity Timeline", color = t.primaryText, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
        }

        items(uiState.timeline.take(25)) { ev ->
            VaniGlassCard(modifier = Modifier.fillMaxWidth(), cornerRadius = 12.dp) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(ev.kind, color = t.primaryAccent, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                    Text(ev.state, color = t.secondaryText, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                }
                Text(ev.message, color = t.primaryText, fontSize = 12.sp)
            }
        }
    }
}

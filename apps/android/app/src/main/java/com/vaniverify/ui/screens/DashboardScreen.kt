package com.vaniverify.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vaniverify.data.SessionUiState
import com.vaniverify.ui.components.VaniGlassCard
import com.vaniverify.ui.theme.LocalVaniTokens
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun DashboardScreen(uiState: SessionUiState, onStart: () -> Unit, onPause: () -> Unit,
    onResume: () -> Unit, onStop: () -> Unit, onOpenPortal: () -> Unit) {
    val t = LocalVaniTokens.current
    val attention = uiState.state == "USER_ACTION_REQUIRED" || uiState.errorCode != "NONE"
    val label = when {
        attention -> "Needs attention"
        uiState.isPaused -> "Paused"
        uiState.state == "WAITING_FOR_BATCH" -> "Waiting for batch"
        uiState.isRunning -> "Running"
        else -> "Ready"
    }
    val counts = uiState.currentBatchProgress.split('/').map { it.trim().toFloatOrNull() ?: 0f }
    val progress = if (counts.size == 2 && counts[1] > 0) (counts[0] / counts[1]).coerceIn(0f, 1f) else 0f
    val elapsed = "%02d:%02d".format(uiState.elapsedMs / 60000, uiState.elapsedMs / 1000 % 60)
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(20.dp, 16.dp, 20.dp, 16.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Icon(Icons.Default.GraphicEq, null, tint = t.primaryAccent, modifier = Modifier.size(28.dp))
                Text("VaniVerify", color = t.primaryText, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Fast Verify", color = t.primaryText, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(Modifier.size(7.dp).background(if (attention) t.warning else t.primaryAccent, CircleShape))
                    Text(label, color = if (attention) t.warning else t.primaryAccent, fontSize = 12.sp)
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Current page", color = t.secondaryText, fontSize = 13.sp)
                    Text(uiState.currentBatchProgress, color = t.primaryText, fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                }
                LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth().height(7.dp), color = t.primaryAccent, trackColor = t.glassBorder)
                HorizontalDivider(color = t.glassBorder.copy(alpha = .4f))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Metric("Records", uiState.processedRecords.toString())
                    Metric("Batches", uiState.confirmedSubmissions.toString())
                    Metric("Elapsed", elapsed)
                }
                Text("Model-free · ${uiState.unverifiedFastYes} unverified", color = t.secondaryText, fontSize = 11.sp)
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = if (attention && uiState.isRunning) onResume else if (!uiState.isRunning) onStart else if (uiState.isPaused) onResume else onPause,
                    modifier = Modifier.weight(1.65f).height(50.dp), colors = ButtonDefaults.buttonColors(containerColor = t.primaryAccent, contentColor = Color(0xFF08231C))) {
                    Icon(if (uiState.isRunning && !uiState.isPaused && !attention) Icons.Default.Pause else Icons.Default.PlayArrow, null)
                    Text(if (attention && uiState.isRunning) " Retry" else if (!uiState.isRunning) " Start" else if (uiState.isPaused) " Resume" else " Pause", fontWeight = FontWeight.SemiBold)
                }
                OutlinedButton(onClick = if (uiState.isRunning) onStop else onOpenPortal, modifier = Modifier.weight(1f).height(50.dp)) {
                    Icon(if (uiState.isRunning) Icons.Default.Stop else Icons.Default.Language, null, tint = t.primaryText)
                    Text(if (uiState.isRunning) " Stop" else " Portal", color = t.primaryText)
                }
            }
        }
        if (attention && uiState.errorMessage != null) item {
            VaniGlassCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(12.dp)) {
                Text("Session needs attention", color = t.warning, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                Text(uiState.errorMessage, color = t.primaryText, fontSize = 12.sp, modifier = Modifier.padding(top = 5.dp))
                TextButton(onClick = onOpenPortal) { Text("Open portal", color = t.primaryAccent) }
            }
        }
        item { Text("Activity", color = t.primaryText, fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
        if (uiState.timeline.isEmpty()) item { Text("Session activity will appear here.", color = t.secondaryText, fontSize = 13.sp) }
        items(uiState.timeline.take(8)) { ev ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                Icon(if (ev.kind.contains("STOP") || ev.kind == "RETRY") Icons.Default.Info else Icons.Default.CheckCircle, null, tint = t.primaryAccent, modifier = Modifier.size(18.dp))
                Column(Modifier.weight(1f)) {
                    Text(ev.message, color = t.primaryText, fontSize = 13.sp)
                    Text(SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(ev.timestampMs)), color = t.secondaryText, fontSize = 11.sp)
                }
            }
        }
        item {
            VaniGlassCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(12.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.GraphicEq, null, tint = t.primaryAccent)
                    Text("Session health", color = t.primaryText, fontSize = 13.sp, modifier = Modifier.weight(1f))
                    Text(uiState.sessionHealth, color = if (attention) t.warning else t.primaryAccent, fontSize = 12.sp)
                }
            }
        }
    }
}

@Composable private fun Metric(label: String, value: String) {
    val t = LocalVaniTokens.current
    Column(horizontalAlignment = Alignment.Start) {
        Text(value, color = t.primaryText, fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
        Text(label, color = t.secondaryText, fontSize = 12.sp)
    }
}

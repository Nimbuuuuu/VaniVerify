package com.vaniverify.ui.screens

import androidx.compose.foundation.clickable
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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vaniverify.data.SessionHistoryRecord
import com.vaniverify.ui.components.VaniGlassCard
import com.vaniverify.ui.theme.LocalVaniTokens
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun HistoryScreen(
    sessions: List<SessionHistoryRecord>,
    onClearHistory: () -> Unit
) {
    val t = LocalVaniTokens.current
    var selected by remember { mutableStateOf<SessionHistoryRecord?>(null) }
    val fmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("Session History", color = t.primaryText, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text("Distinguishes Unverified (Fast Yes) from audio-reviewed runs", color = t.secondaryText, fontSize = 12.sp)
            }
            OutlinedButton(onClick = onClearHistory) { Text("Clear") }
        }

        if (sessions.isEmpty()) {
            VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
                Text("No recorded sessions yet.", color = t.secondaryText, fontSize = 13.sp)
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(sessions) { rec ->
                    VaniGlassCard(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { selected = rec },
                        cornerRadius = 12.dp
                    ) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(fmt.format(Date(rec.startedAtMs)), color = t.primaryText, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            Text(rec.status, color = t.primaryAccent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(
                            "Processed: ${rec.processedRecords} · Batches: ${rec.confirmedSubmissions} · Type: ${rec.verificationType}",
                            color = t.secondaryText,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }
    }

    selected?.let { rec ->
        AlertDialog(
            onDismissRequest = { selected = null },
            title = { Text("Session #${rec.id} Details") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Started: ${fmt.format(Date(rec.startedAtMs))}")
                    Text("Ended: ${fmt.format(Date(rec.endedAtMs))}")
                    Text("Duration: ${rec.durationMs / 1000}s")
                    Text("Processed Records: ${rec.processedRecords}")
                    Text("Confirmed Submissions: ${rec.confirmedSubmissions}")
                    Text("Errors / Recoveries: ${rec.errorCount} / ${rec.recoveryCount}")
                    Text("Outcome Type: ${rec.verificationType}")
                }
            },
            confirmButton = { TextButton(onClick = { selected = null }) { Text("Close") } }
        )
    }
}

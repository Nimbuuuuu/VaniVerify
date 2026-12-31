package com.vaniverify.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.vaniverify.ui.components.VaniGlassCard
import com.vaniverify.ui.theme.LocalVaniTokens

private data class GuideStep(val title: String, val body: String)

private val STEPS = listOf(
    GuideStep("1. Sign In on Swecha Portal", "Open the Portal tab and log into your official corpus.swecha.org account. Cookies stay local inside WebView."),
    GuideStep("2. How Fast Verify Works", "Fast Verify automates Yes selection, batch loading, and confirmed Submit All steps through the Rust state machine."),
    GuideStep("3. Model-Free Limitation", "Android Fast Verify does not analyze audio or run speech models. Records marked with Fast Yes are logged as unverified."),
    GuideStep("4. Background Execution", "Starting a session launches a foreground service notification. Battery savers on some phones may still pause WebView when locked."),
    GuideStep("5. Pause or Stop Anytime", "Use Pause, Resume, or Stop from the Dashboard or directly from the persistent notification.")
)

@Composable
fun OnboardingScreen(onFinish: () -> Unit) {
    val t = LocalVaniTokens.current
    var idx by remember { mutableIntStateOf(0) }
    val step = STEPS[idx]

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        VaniGlassCard(modifier = Modifier.fillMaxWidth()) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("Step ${idx + 1} of ${STEPS.size}", color = t.primaryAccent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                TextButton(onClick = onFinish) { Text("Skip") }
            }
            Spacer(Modifier.height(8.dp))
            Text(step.title, color = t.primaryText, fontSize = 18.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            Text(step.body, color = t.secondaryText, fontSize = 14.sp)
            Spacer(Modifier.height(16.dp))
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                OutlinedButton(enabled = idx > 0, onClick = { idx-- }) { Text("Back") }
                Button(onClick = { if (idx == STEPS.lastIndex) onFinish() else idx++ }) {
                    Text(if (idx == STEPS.lastIndex) "Finish" else "Next")
                }
            }
        }
    }
}

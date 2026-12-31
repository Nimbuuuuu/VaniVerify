package com.vaniverify.ui.screens

import android.annotation.SuppressLint
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.view.ViewGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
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
import androidx.compose.ui.viewinterop.AndroidView
import com.vaniverify.data.PortalController
import com.vaniverify.data.SessionUiState
import com.vaniverify.ui.components.VaniGlassCard
import com.vaniverify.ui.theme.LocalVaniTokens

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun PortalScreen(
    controller: PortalController,
    uiState: SessionUiState,
    active: Boolean = true
) {
    val t = LocalVaniTokens.current
    var webViewRef by remember { mutableStateOf<WebView?>(null) }

    Column(modifier = Modifier.fillMaxSize()) {
        VaniGlassCard(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            cornerRadius = 12.dp
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = { if (webViewRef?.canGoBack() == true) webViewRef?.goBack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = t.primaryText)
                    }
                    IconButton(onClick = { webViewRef?.reload() }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = t.primaryAccent)
                    }
                    Column {
                        Text("Swecha Corpus Portal", color = t.primaryText, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                        Text(
                            "${if (uiState.networkOnline) "Connected" else "Offline"} · Record ${uiState.currentRecordPos}",
                            color = t.secondaryText,
                            fontSize = 11.sp
                        )
                    }
                }
            }
            if (uiState.referenceSentence.isNotBlank()) {
                Text(
                    uiState.referenceSentence,
                    color = t.primaryAccent,
                    fontSize = 12.sp,
                    maxLines = 2
                )
            }
        }

        AndroidView(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            factory = { ctx ->
                controller.ensurePortal().also { existing ->
                    (existing.parent as? ViewGroup)?.removeView(existing)
                    webViewRef = existing
                }
            },
            update = { wv ->
                webViewRef = wv
                wv.isEnabled = active
                wv.importantForAccessibility = if (active) android.view.View.IMPORTANT_FOR_ACCESSIBILITY_AUTO else android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
                controller.attachWebView(wv)
            }
        )
    }
}


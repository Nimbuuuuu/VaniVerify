package com.vaniverify.ui.screens

import android.annotation.SuppressLint
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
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
    uiState: SessionUiState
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
                WebView(ctx).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.mediaPlaybackRequiresUserGesture = false
                    CookieManager.getInstance().setAcceptCookie(true)
                    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                    webChromeClient = WebChromeClient()
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                            val uri: Uri = request?.url ?: return false
                            val host = uri.host ?: ""
                            if (uri.scheme == "https" && (host == "swecha.org" || host.endsWith(".swecha.org"))) {
                                return false
                            }
                            return true
                        }
                    }
                    loadUrl(PortalController.PORTAL_URL)
                    webViewRef = this
                    controller.attachWebView(this)
                }
            },
            update = { wv ->
                webViewRef = wv
                controller.attachWebView(wv)
            }
        )
    }
}

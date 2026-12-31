package com.vaniverify.data

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.webkit.CookieManager
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.net.Uri
import android.annotation.SuppressLint
import androidx.core.content.ContextCompat
import com.vaniverify.core.RustEngineBridge
import com.vaniverify.service.VaniSessionForegroundService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.CancellationException
import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume

data class TimelineEntry(
    val timestampMs: Long,
    val kind: String,
    val state: String,
    val message: String
)

data class SessionUiState(
    val state: String = "IDLE",
    val isRunning: Boolean = false,
    val isPaused: Boolean = false,
    val networkOnline: Boolean = true,
    val backgroundActive: Boolean = false,
    val processedRecords: Long = 0,
    val unverifiedFastYes: Long = 0,
    val confirmedSubmissions: Long = 0,
    val failedActions: Long = 0,
    val recoveryCount: Long = 0,
    val elapsedMs: Long = 0,
    val lastActivityMs: Long = 0,
    val currentRecordPos: String = "-",
    val currentBatchProgress: String = "0 / 0",
    val referenceSentence: String = "",
    val errorCode: String = "NONE",
    val errorMessage: String? = null,
    val timeline: List<TimelineEntry> = emptyList(),
    val sessionHealth: String = "Healthy"
)

class PortalController(private val appContext: Context) {
    companion object {
        const val PORTAL_URL = "https://corpus.swecha.org/tools/audio-proofreading"
        @Volatile
        private var instance: PortalController? = null

        fun get(context: Context): PortalController {
            return instance ?: synchronized(this) {
                instance ?: PortalController(context.applicationContext).also { instance = it }
            }
        }
    }

    val prefs = AppPreferences(appContext)
    val historyDb = SessionHistoryDb(appContext)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var loopJob: Job? = null
    private var engineHandle: Long = 0L
    private var sessionStartMs: Long = 0L
    private var webView: WebView? = null
    private var appVisible = false
    private var foregroundServiceActive = false
    private var lastRouteAttemptMs = 0L
    private var lastCheckpointMs = 0L

    private val _uiState = MutableStateFlow(SessionUiState())
    val uiState: StateFlow<SessionUiState> = _uiState

    private val _settings = MutableStateFlow(prefs.loadSettings())
    val settings: StateFlow<UserSettings> = _settings

    private val scriptsJson: JSONObject by lazy {
        JSONObject(RustEngineBridge.nativeGetPortalScriptsJson())
    }

    fun attachWebView(wv: WebView) {
        webView = wv
    }

    fun currentWebView(): WebView? = webView

    private fun trustedUrl(url: String?): Boolean {
        val uri = url?.let(Uri::parse) ?: return false
        val host = uri.host.orEmpty()
        return uri.scheme == "https" && (host == "swecha.org" || host.endsWith(".swecha.org"))
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun ensurePortal(): WebView {
        webView?.let { return it }
        return WebView(appContext).apply {
            webView = this
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = !trustedUrl(request?.url?.toString())
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (!trustedUrl(url)) return
                    // Login may land on the portal home page. Return to the requested
                    // tool only after the login form has disappeared.
                    view?.evaluateJavascript("JSON.stringify({login:!!document.querySelector('input[type=password]')||/\\/(login|signin|sign-in)(\\/|$)/i.test(location.pathname),tool:location.pathname.replace(/\\/$/,'')==='/tools/audio-proofreading'})") { raw ->
                        val info = runCatching { JSONObject(unwrapJsJson(raw.orEmpty())) }.getOrNull() ?: return@evaluateJavascript
                        if (!info.has("login") || info.optBoolean("login") || info.optBoolean("tool")) return@evaluateJavascript
                        routeToToolIfSafe()
                    }
                }
            }
            loadUrl(PORTAL_URL)
        }
    }

    private fun routeToToolIfSafe() {
        val now = System.currentTimeMillis()
        if (_uiState.value.state == "SUBMITTING" || _uiState.value.state == "WAITING_FOR_CONFIRMATION") return
        if (now - lastRouteAttemptMs < 5000) return
        lastRouteAttemptMs = now
        webView?.loadUrl(PORTAL_URL)
    }

    fun onAppVisible(visible: Boolean) {
        appVisible = visible
        if (visible) {
            webView?.onResume()
        } else if (engineHandle != 0L) {
            saveCheckpointSafe()
        }
    }

    fun setServiceActive(active: Boolean) {
        foregroundServiceActive = active
        _uiState.value = _uiState.value.copy(backgroundActive = active)
    }

    fun updateSettings(next: UserSettings) {
        prefs.saveSettings(next)
        _settings.value = next
    }

    fun isNetworkOnline(): Boolean {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun ensureEngine(): Long {
        if (engineHandle != 0L) return engineHandle
        val s = _settings.value
        val cfg = JSONObject().apply {
            put("batchLimit", s.batchLimit)
            put("maxRetries", s.maxRetries)
            put("autoSubmit", true)
            put("maxRecoveryAttempts", if (s.autoRecovery) 6 else 1)
            put("stallTimeoutMs", 30000L)
        }
        engineHandle = RustEngineBridge.nativeCreateEngine(cfg.toString(), System.currentTimeMillis())
        prefs.loadCheckpoint()?.let { cp ->
            RustEngineBridge.nativeRestoreCheckpoint(engineHandle, cp)
        }
        return engineHandle
    }

    fun startSession() {
        if (loopJob?.isActive == true) return
        ensurePortal()
        val checkpoint = prefs.loadCheckpoint()
        val handle = ensureEngine()
        sessionStartMs = System.currentTimeMillis()
        if (checkpoint == null) RustEngineBridge.nativeStart(handle, sessionStartMs)
        else RustEngineBridge.nativeResume(handle, sessionStartMs)
        _uiState.value = _uiState.value.copy(
            state = "AUTHENTICATING",
            isRunning = true,
            isPaused = false,
            errorCode = "NONE",
            errorMessage = null
        )

        if (_settings.value.backgroundOperation) {
            val svc = Intent(appContext, VaniSessionForegroundService::class.java)
            runCatching { ContextCompat.startForegroundService(appContext, svc) }
        }

        loopJob = scope.launch {
            runLoop(handle)
        }
    }

    fun pauseSession() {
        if (engineHandle == 0L) return
        RustEngineBridge.nativePause(engineHandle, System.currentTimeMillis())
        _uiState.value = _uiState.value.copy(state = "PAUSED", isPaused = true)
        saveCheckpointSafe()
    }

    fun resumeSession() {
        if (engineHandle == 0L) { startSession(); return }
        RustEngineBridge.nativeResume(engineHandle, System.currentTimeMillis())
        _uiState.value = _uiState.value.copy(state = "WAITING_FOR_BATCH", isPaused = false, errorCode = "NONE", errorMessage = null)
        if (loopJob?.isActive != true) {
            loopJob = scope.launch { runLoop(engineHandle) }
        }
        if (appVisible && _settings.value.backgroundOperation && !foregroundServiceActive) {
            runCatching { ContextCompat.startForegroundService(appContext, Intent(appContext, VaniSessionForegroundService::class.java)) }
        }
    }

    fun stopSession() {
        loopJob?.cancel()
        loopJob = null
        if (engineHandle != 0L) {
            RustEngineBridge.nativeStop(engineHandle, System.currentTimeMillis())
            val st = _uiState.value
            if (sessionStartMs > 0L) {
                historyDb.insertSession(
                    startedAtMs = sessionStartMs,
                    endedAtMs = System.currentTimeMillis(),
                    durationMs = st.elapsedMs,
                    processedRecords = st.processedRecords,
                    confirmedSubmissions = st.confirmedSubmissions,
                    errorCount = st.failedActions,
                    recoveryCount = st.recoveryCount,
                    status = "STOPPED",
                    verificationType = "UNVERIFIED_FAST_YES"
                )
            }
            prefs.saveCheckpoint(null)
            RustEngineBridge.nativeDestroyEngine(engineHandle)
            engineHandle = 0L
        }
        _uiState.value = _uiState.value.copy(state = "STOPPED", isRunning = false, isPaused = false, backgroundActive = false)
        appContext.stopService(Intent(appContext, VaniSessionForegroundService::class.java))
    }

    fun clearPortalSession() {
        if (engineHandle != 0L) stopSession()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        webView?.clearCache(true)
        webView?.loadUrl(PORTAL_URL)
    }

    private fun saveCheckpointSafe() {
        if (engineHandle != 0L) {
            val cp = RustEngineBridge.nativeExportCheckpoint(engineHandle)
            prefs.saveCheckpoint(cp)
        }
    }

    private suspend fun evalJs(js: String): String = withContext(Dispatchers.Main) {
        val wv = webView ?: return@withContext ""
        if (wv.url == null || !trustedUrl(wv.url)) return@withContext ""
        withTimeoutOrNull(10000L) { suspendCancellableCoroutine { cont ->
            runCatching { wv.evaluateJavascript(js) { raw ->
                if (cont.isActive) cont.resume(raw ?: "")
            } }.onFailure { if (cont.isActive) cont.resume("") }
        } } ?: ""
    }

    private fun unwrapJsJson(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed == "null") return "{}"
        return if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
            runCatching { JSONObject("{\"v\":$trimmed}").getString("v") }.getOrDefault("{}")
        } else {
            trimmed
        }
    }

    private suspend fun runLoop(handle: Long) {
        val inspectJs = scriptsJson.optString("inspectSnapshotJs")
        val loadJs = scriptsJson.optString("clickLoadBatchJs")
        val submitJs = scriptsJson.optString("clickSubmitAllJs")
        val nextJs = scriptsJson.optString("clickNextPageJs")

        while (scope.isActive && engineHandle == handle) {
            if (!appVisible && (!foregroundServiceActive || !_settings.value.backgroundOperation)) {
                _uiState.value = _uiState.value.copy(sessionHealth = "Waiting for app to reopen", backgroundActive = false)
                delay(3000)
                continue
            }
            val online = isNetworkOnline()
            val rawSnap = if (webView != null && online) evalJs(inspectJs) else ""
            if (online && (rawSnap.isBlank() || rawSnap == "null")) {
                _uiState.value = _uiState.value.copy(sessionHealth = "Waiting for portal", errorCode = "NONE", errorMessage = null)
                saveCheckpointSafe()
                delay(3000)
                continue
            }
            val snapJsonStr = unwrapJsJson(rawSnap)
            val snapObj = runCatching { JSONObject(snapJsonStr) }.getOrElse { JSONObject() }
            snapObj.put("networkOnline", online)
            if (online && !snapObj.has("authenticated")) { delay(2000); continue }
            if (online && snapObj.optBoolean("authenticated") && !snapObj.optBoolean("onProofreading")) {
                if (appVisible) routeToToolIfSafe()
                _uiState.value = _uiState.value.copy(sessionHealth = "Opening proofreading", errorCode = "NONE", errorMessage = null)
                delay(2000)
                continue
            }

            val recordsArr = snapObj.optJSONArray("records") ?: JSONArray()
            val totalCards = snapObj.optInt("cardCount", 0)
            val pendingCards = snapObj.optInt("pendingCardCount", 0)
            val firstPending = (0 until recordsArr.length())
                .map { recordsArr.getJSONObject(it) }
                .firstOrNull { !it.optBoolean("processed", false) }

            val nowMs = System.currentTimeMillis()
            val tickStr = RustEngineBridge.nativeStep(handle, snapObj.toString(), nowMs)
            val tick = runCatching { JSONObject(tickStr) }.getOrElse { JSONObject() }
            val newState = tick.optString("state", "IDLE")
            val stats = tick.optJSONObject("stats") ?: JSONObject()
            val cmd = tick.optJSONObject("command") ?: JSONObject()
            val cmdType = cmd.optString("type", "WAIT")
            val errCode = tick.optString("errorCode", "NONE")
            val errMsg = if (tick.isNull("errorMessage")) null else tick.optString("errorMessage")
            val tlArr = tick.optJSONArray("timeline") ?: JSONArray()

            val timeline = (0 until tlArr.length()).map { i ->
                val e = tlArr.getJSONObject(i)
                TimelineEntry(
                    timestampMs = e.optLong("timestampMs", nowMs),
                    kind = e.optString("kind", ""),
                    state = e.optString("state", ""),
                    message = e.optString("message", "")
                )
            }

            val health = when {
                !online || errCode != "NONE" -> "Attention Needed"
                newState == "RECOVERING" -> "Recovering"
                newState == "PAUSED" -> "Paused"
                else -> "Healthy"
            }

            _uiState.value = _uiState.value.copy(
                state = newState,
                isRunning = newState !in setOf("STOPPED", "COMPLETED", "IDLE"),
                isPaused = newState == "PAUSED",
                networkOnline = online,
                backgroundActive = foregroundServiceActive,
                processedRecords = stats.optLong("processedRecords", 0L),
                unverifiedFastYes = stats.optLong("unverifiedFastYes", 0L),
                confirmedSubmissions = stats.optLong("confirmedSubmissions", 0L),
                failedActions = stats.optLong("failedActions", 0L),
                recoveryCount = stats.optLong("recoveryCount", 0L),
                elapsedMs = stats.optLong("elapsedMs", 0L),
                lastActivityMs = stats.optLong("lastActivityMs", 0L),
                currentRecordPos = if (totalCards > 0) "${(firstPending?.optInt("idx") ?: (totalCards - 1)) + 1} of $totalCards" else "-",
                currentBatchProgress = if (totalCards > 0) "${totalCards - pendingCards} / $totalCards" else "0 / 0",
                referenceSentence = firstPending?.optString("source", "") ?: "",
                errorCode = errCode,
                errorMessage = errMsg,
                timeline = timeline,
                sessionHealth = health
            )
            if (nowMs - lastCheckpointMs >= 5000L) {
                saveCheckpointSafe()
                lastCheckpointMs = nowMs
            }

            when (cmdType) {
                "CLICK_FAST_YES" -> {
                    val idx = cmd.optInt("idx", 0)
                    val recObj = (0 until recordsArr.length())
                        .map { recordsArr.getJSONObject(it) }
                        .firstOrNull { it.optInt("idx") == idx }
                    val js = RustEngineBridge.nativeClickFastYesJs(idx)
                    val clickOut = unwrapJsJson(evalJs(js))
                    val resObj = runCatching { JSONObject(clickOut) }.getOrElse { JSONObject() }
                    if (recObj != null) {
                        RustEngineBridge.nativeRecordClickResult(
                            handle,
                            recObj.toString(),
                            resObj.optBoolean("pending", false),
                            resObj.optBoolean("ok", false),
                            resObj.optString("error", ""),
                            System.currentTimeMillis()
                        )
                        saveCheckpointSafe()
                    }
                    delay(60)
                }
                "CLICK_LOAD_BATCH" -> {
                    evalJs(loadJs)
                    delay(350)
                }
                "CLICK_NEXT_PAGE" -> {
                    evalJs(nextJs)
                    saveCheckpointSafe()
                    delay(650)
                }
                "CLICK_SUBMIT_ALL" -> {
                    saveCheckpointSafe()
                    evalJs(submitJs)
                    saveCheckpointSafe()
                    delay(300)
                }
                "REFRESH_PORTAL" -> {
                    withContext(Dispatchers.Main) { webView?.loadUrl(PORTAL_URL) }
                    saveCheckpointSafe()
                    delay(1200)
                }
                "COMPLETE_SESSION" -> {
                    if (sessionStartMs > 0L) {
                        val st = _uiState.value
                        historyDb.insertSession(
                            startedAtMs = sessionStartMs,
                            endedAtMs = System.currentTimeMillis(),
                            durationMs = st.elapsedMs,
                            processedRecords = st.processedRecords,
                            confirmedSubmissions = st.confirmedSubmissions,
                            errorCount = st.failedActions,
                            recoveryCount = st.recoveryCount,
                            status = "COMPLETED",
                            verificationType = "UNVERIFIED_FAST_YES"
                        )
                    }
                    prefs.saveCheckpoint(null)
                    appContext.stopService(Intent(appContext, VaniSessionForegroundService::class.java))
                    return
                }
                "STOPPED" -> return
                else -> {
                    val waitMs = cmd.optLong("delayMs", cmd.optLong("delay_ms", 1500L)).coerceIn(50L, 15000L)
                    delay(waitMs)
                }
            }
        }
    }
}

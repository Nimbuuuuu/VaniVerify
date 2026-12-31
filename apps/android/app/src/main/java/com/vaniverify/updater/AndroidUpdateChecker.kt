package com.vaniverify.updater

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class AndroidUpdateInfo(
    val updateAvailable: Boolean,
    val currentVersion: String,
    val latestVersion: String,
    val releaseNotes: String,
    val apkDownloadUrl: String?,
    val apkName: String?,
    val sha256Expected: String?,
    val releasePageUrl: String,
    val error: String? = null
)

object AndroidUpdateChecker {
    private const val RELEASES_API = "https://api.github.com/repos/Nimbuuuuu/VaniVerify/releases/latest"
    private const val RELEASES_HTML = "https://github.com/Nimbuuuuu/VaniVerify/releases"

    fun compareSemver(a: String, b: String): Int {
        val pa = a.removePrefix("v").substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
        val pb = b.removePrefix("v").substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
        for (i in 0 until 3) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }

    suspend fun check(currentVersion: String): AndroidUpdateInfo = withContext(Dispatchers.IO) {
        try {
            val conn = (URL(RELEASES_API).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 6000
                readTimeout = 6000
                setRequestProperty("User-Agent", "VaniVerify-Android/$currentVersion")
                setRequestProperty("Accept", "application/vnd.github+json")
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                return@withContext AndroidUpdateInfo(false, currentVersion, currentVersion, "", null, null, null, RELEASES_HTML, "HTTP $code")
            }
            val body = conn.inputStream.bufferedReader().readText()
            val rel = JSONObject(body)
            val latest = rel.optString("tag_name", currentVersion).removePrefix("v")
            val notes = rel.optString("body", "").take(3000)
            val htmlUrl = rel.optString("html_url", RELEASES_HTML)
            val assets = rel.optJSONArray("assets")

            var apkUrl: String? = null
            var apkName: String? = null
            var sumsUrl: String? = null
            if (assets != null) {
                for (i in 0 until assets.length()) {
                    val a = assets.getJSONObject(i)
                    val name = a.optString("name", "")
                    val dl = a.optString("browser_download_url", "")
                    if (name.endsWith(".apk", ignoreCase = true) && dl.startsWith("https://")) {
                        if (apkUrl == null || name.contains("arm64", ignoreCase = true)) {
                            apkUrl = dl
                            apkName = name
                        }
                    } else if (name.startsWith("SHA256SUMS", ignoreCase = true) && dl.startsWith("https://")) {
                        sumsUrl = dl
                    }
                }
            }

            val isNewer = compareSemver(latest, currentVersion) > 0 && apkUrl != null
            AndroidUpdateInfo(
                updateAvailable = isNewer,
                currentVersion = currentVersion,
                latestVersion = latest,
                releaseNotes = notes,
                apkDownloadUrl = apkUrl,
                apkName = apkName,
                sha256Expected = sumsUrl,
                releasePageUrl = htmlUrl
            )
        } catch (e: Exception) {
            AndroidUpdateInfo(false, currentVersion, currentVersion, "", null, null, null, RELEASES_HTML, e.message ?: "Offline")
        }
    }
}

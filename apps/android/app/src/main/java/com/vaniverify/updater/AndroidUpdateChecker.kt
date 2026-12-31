package com.vaniverify.updater

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import org.json.JSONArray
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
    private const val RELEASES_API = "https://api.github.com/repos/Nimbuuuuu/VaniVerify/releases?per_page=50"
    private const val RELEASES_HTML = "https://github.com/Nimbuuuuu/VaniVerify/releases"

    fun compareSemver(a: String, b: String): Int {
        val pa = a.removePrefix("android-").removePrefix("v").substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
        val pb = b.removePrefix("android-").removePrefix("v").substringBefore("-").split(".").map { it.toIntOrNull() ?: 0 }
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
            conn.disconnect()
            val releases = JSONArray(body)
            val rel = (0 until releases.length()).mapNotNull { releases.optJSONObject(it) }
                .filter { candidate ->
                    val tag = candidate.optString("tag_name")
                    !candidate.optBoolean("draft") && !candidate.optBoolean("prerelease") &&
                        Regex("^android-v[0-9]+\\.[0-9]+\\.[0-9]+$").matches(tag) &&
                        candidate.optJSONArray("assets")?.let { assets ->
                            (0 until assets.length()).any { idx -> assets.optJSONObject(idx)?.optString("name") == "VaniVerify-Android.apk" }
                        } == true
                }.maxWithOrNull { a, b -> compareSemver(a.optString("tag_name"), b.optString("tag_name")) }
                ?: return@withContext AndroidUpdateInfo(false, currentVersion, currentVersion, "", null, null, null, RELEASES_HTML, "No published Android release yet")
            val latest = rel.optString("tag_name", currentVersion).removePrefix("android-v")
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
                    if (name == "VaniVerify-Android.apk" && dl.startsWith("https://github.com/Nimbuuuuu/VaniVerify/releases/download/")) {
                        if (apkUrl == null) {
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

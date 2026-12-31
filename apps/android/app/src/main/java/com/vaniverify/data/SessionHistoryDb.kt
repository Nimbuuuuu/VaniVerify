package com.vaniverify.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class SessionHistoryRecord(
    val id: Long,
    val startedAtMs: Long,
    val endedAtMs: Long,
    val durationMs: Long,
    val processedRecords: Long,
    val confirmedSubmissions: Long,
    val errorCount: Long,
    val recoveryCount: Long,
    val status: String,
    val verificationType: String // e.g., "UNVERIFIED_FAST_YES"
)

class SessionHistoryDb(context: Context) : SQLiteOpenHelper(context.applicationContext, "vaniverify_history.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE session_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                started_at_ms INTEGER NOT NULL,
                ended_at_ms INTEGER NOT NULL,
                duration_ms INTEGER NOT NULL,
                processed_records INTEGER NOT NULL,
                confirmed_submissions INTEGER NOT NULL,
                error_count INTEGER NOT NULL,
                recovery_count INTEGER NOT NULL,
                status TEXT NOT NULL,
                verification_type TEXT NOT NULL
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

    fun insertSession(
        startedAtMs: Long,
        endedAtMs: Long,
        durationMs: Long,
        processedRecords: Long,
        confirmedSubmissions: Long,
        errorCount: Long,
        recoveryCount: Long,
        status: String,
        verificationType: String = "UNVERIFIED_FAST_YES"
    ) {
        val cv = ContentValues().apply {
            put("started_at_ms", startedAtMs)
            put("ended_at_ms", endedAtMs)
            put("duration_ms", durationMs)
            put("processed_records", processedRecords)
            put("confirmed_submissions", confirmedSubmissions)
            put("error_count", errorCount)
            put("recovery_count", recoveryCount)
            put("status", status)
            put("verification_type", verificationType)
        }
        writableDatabase.insert("session_history", null, cv)
    }

    fun listSessions(): List<SessionHistoryRecord> {
        val out = mutableListOf<SessionHistoryRecord>()
        val cur = readableDatabase.rawQuery(
            "SELECT id, started_at_ms, ended_at_ms, duration_ms, processed_records, confirmed_submissions, error_count, recovery_count, status, verification_type FROM session_history ORDER BY id DESC LIMIT 200",
            null
        )
        cur.use {
            while (it.moveToNext()) {
                out += SessionHistoryRecord(
                    id = it.getLong(0),
                    startedAtMs = it.getLong(1),
                    endedAtMs = it.getLong(2),
                    durationMs = it.getLong(3),
                    processedRecords = it.getLong(4),
                    confirmedSubmissions = it.getLong(5),
                    errorCount = it.getLong(6),
                    recoveryCount = it.getLong(7),
                    status = it.getString(8),
                    verificationType = it.getString(9)
                )
            }
        }
        return out
    }

    fun clearAll() {
        writableDatabase.delete("session_history", null, null)
    }
}

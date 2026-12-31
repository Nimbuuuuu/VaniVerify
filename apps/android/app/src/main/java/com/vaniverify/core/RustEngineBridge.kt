package com.vaniverify.core

object RustEngineBridge {
    init {
        System.loadLibrary("vaniverify_core")
    }

    external fun nativeVersion(): String
    external fun nativeCreateEngine(configJson: String, nowMs: Long): Long
    external fun nativeDestroyEngine(handle: Long)
    external fun nativeStart(handle: Long, nowMs: Long)
    external fun nativePause(handle: Long, nowMs: Long)
    external fun nativeResume(handle: Long, nowMs: Long)
    external fun nativeStop(handle: Long, nowMs: Long)
    external fun nativeStep(handle: Long, snapshotJson: String, nowMs: Long): String
    external fun nativeRecordClickResult(
        handle: Long,
        recordJson: String,
        pending: Boolean,
        ok: Boolean,
        errorStr: String,
        nowMs: Long
    )
    external fun nativeExportCheckpoint(handle: Long): String
    external fun nativeRestoreCheckpoint(handle: Long, checkpointJson: String): Boolean
    external fun nativeGetPortalScriptsJson(): String
    external fun nativeClickFastYesJs(idx: Int): String
}

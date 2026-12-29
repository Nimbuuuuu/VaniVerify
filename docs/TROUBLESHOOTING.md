# Troubleshooting

- **`MODEL_NOT_INSTALLED` error:** Open **Models & HW** and click **Install Model** (or download the standard offline installer).
- **Audio fails to decode:** Check the error in **Dashboard → Live Activity Log**. Corrupted buffers or truncated clips (<100 ms) are classified `DECODE_ERROR` rather than dataset skips.
- **Website login expired during batch:** Swecha URLs expire periodically; VaniVerify reloads the page automatically on HTTP 401/403 or prompts you to click **Show Browser** to sign in again.
- **Update won't launch immediately during verification:** VaniVerify intentionally defers installer launch until active verification stops so current work is never interrupted.
- **DirectML / GPU shows CPU:** Look at the fallback explanation in **Models & HW**; `onnxruntime-node@1.21.0` falls back to CPU when DirectML times out or fails INT8 Whisper warmup.

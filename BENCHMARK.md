# VaniVerify — Real Telugu Verification Benchmark (v3.0.0)

## 1. Benchmark Methodology & Dataset Separation
- **Audio Corpus:** Google / OpenSLR 66 Crowdsourced High-Quality Telugu Multi-Speaker Speech Data Set (`CC-BY-SA-4.0`, female multi-speaker test set).
- **Split Separation:** Recordings `0..19` were kept strictly separated for threshold calibration. All reported metrics below are measured on **105 independent evaluation cases** starting at index `20`:
  - `55` normal-volume matching human Telugu recordings (varied speakers and lengths)
  - `5` quiet human Telugu recordings (`8%` gain attenuation, testing quiet-speech preservation vs. false silence)
  - `20` genuinely mismatching real human Telugu audio-sentence pairs
  - `15` adversarial minimal-edit traps generated on real audio (5 missing words, 5 injected negations, 5 altered numbers)
  - `10` controlled non-speech audio clips (`5` genuine silence, `3` broadband noise, `2` continuous tonal music)
- **Hardware Under Test:** Intel Core i7-14650HX (24 logical threads), 23.7 GB RAM, NVIDIA GeForce RTX 5060 Laptop GPU (DirectML probe timed out at >25s on INT8 Whisper ops; inference verified and executed on CPU).
- **Script:** Reproducible via `npm run benchmark` (`scripts/benchmark.mjs`).

## 2. v2.1.0 vs. v3.0.0 Measured Results (Identical 105 Cases)

Model under evaluation: `vasista22/whisper-telugu-base` (INT8 ONNX, ~327 MB).

| Metric | v2.1.0 Logic (on same transcripts) | v3.0.0 Decision Engine (`BALANCED`) |
| --- | --- | --- |
| **Correct Match Rate (Auto-Approved True Positives)** | `34/60` (`56.7%`) | `31/60` (`51.7%`) |
| **False Approval Rate (Negative + Adversarial Traps)** | `3/35` (`8.6%` false approvals) | **`0/35` (`0.0%`)** |
| **False Rejection / Held for Review Rate on Positives** | `26/60` (`43.3%` skipped to `other`) | `29/60` (`48.3%` routed to Review Queue) |
| **Incorrect Skip Rate on Valid Speech** | `58/95` (`61.1%` skipped as `other`) | **`0/95` (`0.0%`)** |
| **Manual Review Queue Routing** | `0%` (silently skipped) | `64/105` (`61.0%`) |
| **Non-Speech Classification (Silence / Noise / Music)** | `8/10` (failed both music clips) | **`10/10` (`100%`)** |
| **Average WER / CER (Positive Matches)** | — | `0.272` WER / `0.117` CER |
| **Cold Model Init Time** | — | `3,349 ms` |
| **Average Verification Latency** | — | `3,386 ms` |
| **P95 Verification Latency** | — | `7,827 ms` |
| **Real-Time Factor (RTF)** | — | `0.815x` (CPU) |
| **Peak Worker RSS Memory** | — | `1,318 MB` |

## 3. Multilingual `Xenova/whisper-small` (`q8`) Comparison Summary
Earlier measurement on Telugu speech established that multilingual `Xenova/whisper-small` (`q8`) achieved `0/5` (`0%`) matches (`17,676 ms` avg inference, `2,323 MB` RSS) due to Devanagari/Hindi script hallucination on Telugu audio. Retaining `vasista22/whisper-telugu-base` (INT8 ONNX) remains essential for Telugu accuracy.

## 4. `generation_config.json` `use_cache` Ablation (6 Real OpenSLR 66 Clips)
- `use_cache: false`: `11,187 ms` total (`1,865 ms` avg), identical transcripts
- `use_cache: true`: `11,451 ms` total (`1,909 ms` avg), identical transcripts
Keeping `use_cache: false` preserves verified manifest SHA-256 checksums without sacrificing speed.

## 5. Limitations
- Unfamiliar multi-speaker OpenSLR clips exhibit a baseline `0.272` WER with `whisper-telugu-base` INT8 ONNX on CPU; v3.0.0 prioritizes **0.0% false approvals** and **0.0% false skips on valid speech** by sending borderline recordings to the Review Queue rather than guessing.
- Prebuilt `onnxruntime-node@1.21.0` lacks CUDA EP and hangs on DirectML INT8 Whisper execution, so inference executes on CPU.

## v3.1.0 internal ASR smoke benchmark (before restoring model-free Fast Verify) (2026-12-29)

Command: `node scripts/benchmark.mjs --fast-smoke`. Three held-out OpenSLR 66 recordings, two matching and one deliberately mismatched, with a warmed local INT8 model. This is a small regression check, not a replacement for the full evaluation above.

| Mode | Correct cases | Mean verification time |
|---|---:|---:|
| Fast Verify | 3/3 | 1,576 ms |
| Balanced Verify | 3/3 | 1,465 ms |

All six measured runs completed in one verification pass. The earlier implementation incorrectly treated a recovered token-budget retry as a truncated transcript and falsely rejected one exact match. The corrected retry flag and token budget produced the results above. The internal single-pass ASR setting avoids a second verification pass on borderline recordings, but the small sample does not establish a throughput advantage over Balanced or production accuracy. Timings exclude portal networking, browser decoding, and action confirmation.

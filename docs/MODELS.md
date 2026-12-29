# Speech Recognition Models & Hardware Adaptation

## Primary Bundled Model
- **Upstream Model:** [`vasista22/whisper-telugu-base`](https://huggingface.co/vasista22/whisper-telugu-base)
- **License:** Apache-2.0
- **Format:** Dynamic INT8 quantized ONNX (`encoder_model_quantized.onnx` + `decoder_model_merged_quantized.onnx`)
- **Total Size on Disk:** ~327 MB (`342,866,870` bytes across 12 manifest files)
- **Manifest:** Tracked with exact byte sizes and SHA-256 checksums in `electron/model-manifest.json`

## Why Multilingual `Xenova/whisper-small` Was Replaced
In testing on real Telugu speech, multilingual `Xenova/whisper-small` (`q8`) frequently output Hindi Devanagari text for Telugu audio (`0/5` matches, `17.6s` avg latency), causing widespread false mismatches. The Telugu-specialized `whisper-telugu-base` model outputs native Telugu script accurately (`~1.8s` average on CPU).

## Execution Providers & Safe GPU Probing
- `onnxruntime-node@1.21.0` ships with `cpu` and `dml` (DirectML) backends; CUDA is not bundled in prebuilt Windows npm packages.
- On Windows hardware with discrete GPUs (such as RTX 5060), DirectML hangs indefinitely (>25s) on INT8 quantized Whisper ops.
- VaniVerify runs GPU execution probes inside an isolated child process with a hard 12s timeout (`ELECTRON_RUN_AS_NODE=1`) so driver hangs or native crashes never terminate the main app, and transparently falls back to verified CPU inference.

## Adaptive Quality Profiles
- **AUTO:** Selects `BALANCED` on >=6 GB RAM & >4 threads, or `FAST` on constrained systems.
- **FAST:** Single-pass greedy decoding (`numBeams: 1`, `allowSecondPass: false`), full critical safeguards preserved.
- **BALANCED:** Single-pass greedy decoding with selective Pass 2 (`numBeams: 2`, gain-normalized audio) when Pass 1 is uncertain.
- **ACCURACY:** Beam search (`numBeams: 2` Pass 1 / `numBeams: 3` Pass 2) for highest transcript precision.

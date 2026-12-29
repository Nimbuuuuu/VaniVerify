/**
 * Optimized ONNX Whisper ASR Engine:
 * - Single shared initPromise
 * - Bounded queue with timeout recycling guard (prevents overlapping timed-out inference)
 * - Long-recording chunking (>28s split cleanly with overlap)
 * - Duration-aware token budget & truncation retry
 * - Safe disposal & corrupted cache recovery
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { getHardwareProfile, markProviderFailed } = require("./hardware-profiler.cjs");
const { selectModelConfig } = require("./model-manager.cjs");

const CACHE_DIR = path.join(process.env.LOCALAPPDATA || os.homedir(), "VaniVerifyData", "models");
const MAX_QUEUE_DEPTH = 8;

let activePipe = null;
let activeModelId = null;
let activeProvider = null;
let initPromise = null;
let queueDepth = 0;
let queueTail = Promise.resolve();
let busyTimedOut = false;

function getCacheDir() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  return CACHE_DIR;
}

function purgeCorruptedModelCache(modelId) {
  if (!modelId || fs.existsSync(modelId)) return; // never delete bundled local resource tree automatically
  const modelDir = path.join(CACHE_DIR, ...modelId.split("/"));
  if (fs.existsSync(modelDir)) {
    fs.rmSync(modelDir, { recursive: true, force: true });
  }
}

async function disposeActiveModel() {
  if (activePipe && typeof activePipe.dispose === "function") {
    try {
      await activePipe.dispose();
    } catch {}
  }
  activePipe = null;
  activeModelId = null;
  activeProvider = null;
}

async function loadPipelineWithFallback(modelId, dtype, preferredProvider, onLog) {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = getCacheDir();
  const isLocalDir = fs.existsSync(modelId);
  env.allowLocalModels = isLocalDir;
  env.allowRemoteModels = !isLocalDir;

  const providersToTry = preferredProvider && preferredProvider !== "cpu"
    ? [preferredProvider, "cpu"]
    : ["cpu"];

  for (const provider of providersToTry) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        let lastPct = -1;
        const pipe = await pipeline("automatic-speech-recognition", modelId, {
          dtype: dtype || "q8",
          device: provider,
          progress_callback: (p) => {
            if (p.status === "progress" && typeof p.progress === "number") {
              const pct = Math.floor(p.progress);
              if (pct >= lastPct + 10) {
                lastPct = pct;
                onLog?.(`Loading ${path.basename(modelId)} (${p.file || ""}): ${pct}%`);
              }
            }
          },
        });
        const isTeluguOnly = /whisper-telugu/i.test(modelId);
        await pipe(new Float32Array(8000), {
          max_new_tokens: 16,
          num_beams: 1,
          return_timestamps: false,
          ...(isTeluguOnly ? {} : { language: "telugu", task: "transcribe" }),
        });
        return { pipe, provider };
      } catch (err) {
        const msg = err?.message || String(err);
        if (attempt === 0 && !isLocalDir && /Protobuf parsing failed|Load model .* failed/i.test(msg)) {
          onLog?.(`Detected corrupted cache for ${modelId}; cleaning and retrying...`);
          purgeCorruptedModelCache(modelId);
          continue;
        }
        if (provider !== "cpu") {
          markProviderFailed(provider, msg);
          onLog?.(`Provider ${provider} failed (${msg}); falling back to CPU.`);
        } else {
          throw err;
        }
      }
    }
  }
  throw new Error(`Failed to initialize ${modelId}`);
}

async function ensureModel(modelId, dtype = "q8", onLog) {
  if (busyTimedOut) throw new Error("WORKER_RECYCLE_REQUIRED");
  if (activePipe && activeModelId === modelId) {
    return { pipe: activePipe, modelId: activeModelId, provider: activeProvider, coldStart: false };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const t0 = performance.now();
    await disposeActiveModel();
    const hw = await getHardwareProfile();
    onLog?.(`Initializing ${path.basename(modelId)} (${dtype}) [provider: ${hw.activeProvider.toUpperCase()}]...`);
    const { pipe, provider } = await loadPipelineWithFallback(modelId, dtype, hw.activeProvider, onLog);
    activePipe = pipe;
    activeModelId = modelId;
    activeProvider = provider;
    const initMs = Math.round(performance.now() - t0);
    onLog?.(`Model ready on ${provider.toUpperCase()} (${initMs}ms).`);
    return { pipe: activePipe, modelId: activeModelId, provider: activeProvider, coldStart: true, initMs };
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

function enqueueInference(fn, timeoutMs = 45000, cancelSignal = null) {
  if (busyTimedOut) {
    return Promise.reject(new Error("WORKER_RECYCLE_REQUIRED"));
  }
  if (queueDepth >= MAX_QUEUE_DEPTH) {
    return Promise.reject(new Error("INFERENCE_QUEUE_FULL"));
  }
  queueDepth++;

  const task = queueTail.then(async () => {
    if (cancelSignal?.aborted) throw new Error("CANCELLED");
    if (busyTimedOut) throw new Error("WORKER_RECYCLE_REQUIRED");
    let timer;
    try {
      return await Promise.race([
        fn(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            busyTimedOut = true;
            reject(new Error("INFERENCE_TIMEOUT"));
          }, timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  });

  queueTail = task.catch(() => {}).finally(() => {
    queueDepth = Math.max(0, queueDepth - 1);
  });
  return task;
}

async function runSingleChunk(pipe, chunk, genOpts) {
  let out = await pipe(chunk, genOpts);
  let text = String(out?.text || "").trim();
  let truncated = false;

  if (pipe.tokenizer && text) {
    try {
      const tokCount = pipe.tokenizer.encode(text, { add_special_tokens: false }).length;
      if (tokCount >= genOpts.max_new_tokens - 4 && genOpts.max_new_tokens < 440) {
        const expanded = Math.min(440, genOpts.max_new_tokens * 2);
        out = await pipe(chunk, { ...genOpts, max_new_tokens: expanded });
        text = String(out?.text || "").trim();
        truncated = pipe.tokenizer.encode(text, { add_special_tokens: false }).length >= expanded - 4;
      } else if (tokCount >= genOpts.max_new_tokens - 4) { truncated = true; }
    } catch {}
  }
  return { text, truncated };
}

async function transcribePcm16k(pcmArray, options = {}) {
  const {
    modelId,
    dtype = "q8",
    numBeams = 1,
    audioDurationSec = null,
    maxNewTokens = null,
    timeoutMs = 60000,
    cancelSignal = null,
    onLog = null,
  } = options;

  const { pipe, provider, coldStart, initMs } = await ensureModel(modelId, dtype, onLog);
  const float32 = pcmArray instanceof Float32Array ? pcmArray : new Float32Array(pcmArray);
  const durationSec = audioDurationSec || float32.length / 16000;

  return enqueueInference(async () => {
    const t0 = performance.now();
    const isTeluguOnly = /whisper-telugu/i.test(modelId);
    const maxChunkSamples = 28 * 16000;
    const strideSamples = 25 * 16000;

    let fullText;
    let anyTruncated = false;

    if (float32.length <= maxChunkSamples) {
      const budget = maxNewTokens || Math.min(240, Math.max(128, Math.ceil(durationSec * 18)));
      const res = await runSingleChunk(pipe, float32, {
        num_beams: numBeams,
        max_new_tokens: budget,
        return_timestamps: false,
        ...(isTeluguOnly ? {} : { language: "telugu", task: "transcribe" }),
      });
      fullText = res.text;
      anyTruncated = res.truncated;
    } else {
      const parts = [];
      for (let off = 0; off < float32.length; off += strideSamples) {
        if (cancelSignal?.aborted) throw new Error("CANCELLED");
        const slice = float32.subarray(off, Math.min(float32.length, off + maxChunkSamples));
        if (slice.length < 1600) break;
        const budget = maxNewTokens || Math.min(200, Math.max(64, Math.ceil((slice.length / 16000) * 12)));
        const res = await runSingleChunk(pipe, slice, {
          num_beams: numBeams,
          max_new_tokens: budget,
          return_timestamps: false,
          ...(isTeluguOnly ? {} : { language: "telugu", task: "transcribe" }),
        });
        if (res.text) parts.push(res.text);
        if (res.truncated) anyTruncated = true;
        if (off + maxChunkSamples >= float32.length) break;
      }
      fullText = parts.join(" ").replace(/\s+/g, " ").trim();
    }

    const inferMs = Math.round(performance.now() - t0);
    return {
      text: fullText,
      provider,
      modelId,
      coldStart,
      initMs: initMs || 0,
      inferMs,
      truncated: anyTruncated,
    };
  }, timeoutMs, cancelSignal);
}

async function getEngineContext(mode = "AUTO") {
  const hw = await getHardwareProfile();
  const modelCfg = selectModelConfig(hw, mode);
  return { hw, modelCfg, activeProvider, activeModelId };
}

module.exports = {
  CACHE_DIR,
  ensureModel,
  transcribePcm16k,
  disposeActiveModel,
  getEngineContext,
  purgeCorruptedModelCache,
};

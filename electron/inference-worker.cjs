/** Dedicated worker_threads inference, DSP, VAD & comparison worker */
const { parentPort } = require("worker_threads");
const { getHardwareProfile } = require("./hardware-profiler.cjs");
const { selectModelConfig } = require("./model-manager.cjs");
const { ensureModel, disposeActiveModel } = require("./asr-engine.cjs");
const { computeWaveformEnvelope } = require("./audio-dsp.cjs");
const { verifyAudioRecord } = require("./verification-engine.cjs");
const { PerformanceMonitor } = require("./performance-monitor.cjs");

const perf = new PerformanceMonitor();
let currentCancel = null;

parentPort.on("message", async (msg) => {
  const { id, type, payload } = msg;
  try {
    if (type === "init") {
      const hw = await getHardwareProfile({ forceRefresh: Boolean(payload?.forceRefresh) });
      const cfg = selectModelConfig(hw, payload?.mode || "AUTO");
      const info = await ensureModel(cfg.primary.id, cfg.primary.dtype, (text) => {
        parentPort.postMessage({ type: "log", text });
      });
      parentPort.postMessage({
        id,
        ok: true,
        result: { hw, modelCfg: cfg, provider: info.provider, initMs: info.initMs || 0 },
      });
    } else if (type === "verify") {
      currentCancel = { aborted: false };
      const pcm = new Float32Array(payload.pcmBuffer);
      const waveform = computeWaveformEnvelope(pcm, 96);
      const res = await verifyAudioRecord({
        pcm,
        expectedText: payload.expectedText,
        modelId: payload.modelId,
        dtype: payload.dtype,
        strictness: payload.strictness || "balanced",
        verificationMode: payload.verificationMode || "verify",
        qualityMode: payload.qualityMode || "AUTO",
        bypassVad: Boolean(payload.bypassVad),
        cancelSignal: currentCancel,
        onLog: (text) => parentPort.postMessage({ type: "log", text }),
      });
      perf.record({
        totalMs: res.timings?.totalMs || 0,
        asr1Ms: res.timings?.asr1Ms || 0,
        asr2Ms: res.timings?.asr2Ms || 0,
        vadMs: res.timings?.vadMs || 0,
        dspMs: res.timings?.preprocessMs || 0,
        compareMs: res.timings?.compareMs || 0,
        fetchMs: payload.fetchMs || 0,
        decodeMs: payload.decodeMs || 0,
        audioSec: res.vad?.durationSec || 0,
      });
      parentPort.postMessage({
        id,
        ok: true,
        result: { ...res, waveform, recordId: payload.recordId, perf: perf.summary() },
      });
    } else if (type === "cancel") {
      if (currentCancel) currentCancel.aborted = true;
      parentPort.postMessage({ id, ok: true });
    } else if (type === "dispose") {
      await disposeActiveModel();
      parentPort.postMessage({ id, ok: true });
    }
  } catch (err) {
    parentPort.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
});

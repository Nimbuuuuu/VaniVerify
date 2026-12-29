/**
 * Asynchronous cached hardware profiler with isolated-process ONNX Execution Provider probing.
 * Never displays GPU acceleration unless an isolated warmup inference actually succeeds.
 */
const os = require("os");
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { promisify } = require("util");
const ort = require("onnxruntime-node");

const execFileAsync = promisify(execFile);

let cachedProfile = null;
const failedProviders = new Map();

async function queryNvidiaGpus() {
  try {
    const { stdout } = await execFileAsync(
      "nvidia-smi",
      ["--query-gpu=name,memory.total,memory.free,driver_version", "--format=csv,noheader,nounits"],
      { windowsHide: true, timeout: 3000 }
    );
    const lines = String(stdout || "").trim().split(/\r?\n/).filter(Boolean);
    return lines.map((line) => {
      const [name, totalMb, freeMb, driver] = line.split(",").map((s) => s.trim());
      return {
        name,
        vendor: "NVIDIA",
        dedicatedVramGb: Number((Number(totalMb) / 1024).toFixed(2)),
        availableVramGb: Number((Number(freeMb) / 1024).toFixed(2)),
        driverVersion: driver || null,
      };
    });
  } catch {
    return [];
  }
}

async function queryWindowsGpus() {
  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterCompatibility,AdapterRAM | ConvertTo-Json -Compress",
      ],
      { windowsHide: true, timeout: 4000 }
    );
    if (!stdout || !stdout.trim()) return [];
    const parsed = JSON.parse(stdout.trim());
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((g) => ({
      name: g.Name || "Unknown GPU",
      vendor: g.AdapterCompatibility || "Unknown",
      dedicatedVramGb: g.AdapterRAM ? Number((Number(g.AdapterRAM) / 1024 ** 3).toFixed(2)) : 0,
      availableVramGb: null,
      driverVersion: null,
    }));
  } catch {
    return [];
  }
}

function getRuntimeBackends() {
  try {
    if (typeof ort.listSupportedBackends === "function") {
      return ort.listSupportedBackends().map((b) => b.name);
    }
  } catch {}
  return ["cpu"];
}

function markProviderFailed(provider, reason) {
  failedProviders.set(provider, String(reason || "Initialization failed"));
}

function getFailedProviders() {
  return Object.fromEntries(failedProviders.entries());
}

/**
 * Runs a risky GPU execution provider compatibility check inside an isolated Node child process
 * so a native crash, driver fault, or DirectML hang cannot crash or hang the main Electron process.
 */
function probeExecutionProviderIsolated(provider, modelDir, timeoutMs = 12000) {
  if (!provider || provider === "cpu") {
    return Promise.resolve({ ok: true, provider: "cpu", latencyMs: 0, reason: null });
  }
  if (!modelDir || !fs.existsSync(path.join(modelDir, "onnx", "encoder_model_quantized.onnx"))) {
    return Promise.resolve({ ok: false, provider, reason: "Model files not present yet for GPU probe." });
  }

  return new Promise((resolve) => {
    const script = `
      const { pipeline, env } = require("@huggingface/transformers");
      (async () => {
        env.allowLocalModels = true;
        env.allowRemoteModels = false;
        const t0 = Date.now();
        const pipe = await pipeline("automatic-speech-recognition", process.env.PROBE_MODEL_DIR, {
          dtype: "q8",
          device: process.env.PROBE_EP,
        });
        await pipe(new Float32Array(8000), { max_new_tokens: 8, num_beams: 1 });
        await pipe.dispose?.();
        process.stdout.write(JSON.stringify({ ok: true, latencyMs: Date.now() - t0 }));
      })().catch((e) => {
        process.stderr.write(e && e.message ? e.message : String(e));
        process.exit(1);
      });
    `;

    const child = spawn(process.execPath, ["-e", script], {
      cwd: path.resolve(__dirname, ".."),
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        PROBE_EP: provider,
        PROBE_MODEL_DIR: modelDir,
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill("SIGKILL"); } catch {}
      resolve({
        ok: false,
        provider,
        reason: `Isolated ${provider.toUpperCase()} probe timed out after ${timeoutMs}ms (hanging on INT8 Whisper ops); falling back to CPU.`,
      });
    }, timeoutMs);

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        try {
          const parsed = JSON.parse(stdout.trim().split(/\r?\n/).pop() || "{}");
          if (parsed.ok) {
            resolve({ ok: true, provider, latencyMs: parsed.latencyMs || 0, reason: null });
            return;
          }
        } catch {}
      }
      resolve({
        ok: false,
        provider,
        reason: stderr.trim().slice(0, 240) || `Isolated ${provider.toUpperCase()} probe exited cleanly with code ${code}.`,
      });
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, provider, reason: err.message });
    });
  });
}

function resolveDefaultModelDir() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "models", "whisper-telugu-base") : "",
    path.join(process.env.LOCALAPPDATA || os.homedir(), "VaniVerifyData", "models", "whisper-telugu-base"),
    path.resolve(__dirname, "..", "models", "whisper-telugu-base"),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(path.join(c, "onnx", "encoder_model_quantized.onnx"))) || null;
}

async function getHardwareProfile({ forceRefresh = false, runProviderProbe = false } = {}) {
  if (cachedProfile && !forceRefresh) return cachedProfile;
  if (forceRefresh) failedProviders.clear();

  const cpus = os.cpus() || [];
  const logicalThreads = cpus.length || 1;
  const cpuModel = cpus[0]?.model?.trim() || "Unknown CPU";
  const totalRamGb = Number((os.totalmem() / 1024 ** 3).toFixed(1));
  const freeRamGb = Number((os.freemem() / 1024 ** 3).toFixed(1));

  let gpus = await queryNvidiaGpus();
  if (!gpus.length && process.platform === "win32") {
    gpus = await queryWindowsGpus();
  }

  const backends = getRuntimeBackends();
  const primaryGpu = gpus[0] || null;
  const hasDiscreteGpu = gpus.some((g) => g.vendor === "NVIDIA" || g.dedicatedVramGb >= 2);

  let requestedProvider = "cpu";
  let activeProvider = "cpu";
  let fallbackReason = null;
  let probeVerified = false;

  if (backends.includes("cuda") && gpus.some((g) => g.vendor === "NVIDIA")) {
    requestedProvider = "cuda";
  } else if (backends.includes("dml") && hasDiscreteGpu) {
    requestedProvider = "dml";
  }

  if (requestedProvider !== "cpu") {
    if (runProviderProbe) {
      const probe = await probeExecutionProviderIsolated(requestedProvider, resolveDefaultModelDir());
      if (probe.ok) {
        activeProvider = requestedProvider;
        probeVerified = true;
      } else {
        markProviderFailed(requestedProvider, probe.reason);
        fallbackReason = probe.reason;
        activeProvider = "cpu";
      }
    } else if (failedProviders.has(requestedProvider)) {
      fallbackReason = failedProviders.get(requestedProvider);
      activeProvider = "cpu";
    } else {
      // On onnxruntime-node@1.21.0, CUDA is not bundled and DirectML hangs on INT8 quantized Whisper unless probe passes.
      fallbackReason = `${requestedProvider.toUpperCase()} detected (${primaryGpu?.name || "GPU"}); run hardware probe in Model Manager to verify ONNX compatibility, defaulting safely to CPU.`;
      activeProvider = "cpu";
    }
  }

  cachedProfile = {
    cpuModel,
    logicalThreads,
    totalRamGb,
    freeRamGb,
    gpus,
    primaryGpu,
    supportedBackends: backends,
    requestedProvider,
    activeProvider,
    probeVerified,
    fallbackReason,
    failedProviders: getFailedProviders(),
    checkedAt: new Date().toISOString(),
  };
  return cachedProfile;
}

async function rerunHardwareDetection() {
  cachedProfile = null;
  return getHardwareProfile({ forceRefresh: true, runProviderProbe: true });
}

function invalidateHardwareCache() {
  cachedProfile = null;
}

module.exports = {
  getHardwareProfile,
  rerunHardwareDetection,
  invalidateHardwareCache,
  markProviderFailed,
  getFailedProviders,
  probeExecutionProviderIsolated,
};

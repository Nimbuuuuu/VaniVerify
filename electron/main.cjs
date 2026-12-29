/**
 * VaniVerify v3.0.0 — Main Electron Process
 * Free & Open Source Local Telugu Audio Proofreading Suite.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Worker } = require("worker_threads");
const { app, BrowserWindow, WebContentsView, ipcMain, dialog, session, shell } = require("electron");
const { getHardwareProfile, rerunHardwareDetection } = require("./hardware-profiler.cjs");
const { selectModelConfig, verifyModelInstallation, installOrRepairTeluguModel, manifest } = require("./model-manager.cjs");
const { UpdateManager, GITHUB_RELEASES_PAGE } = require("./updater.cjs");
const { PrivacySettingsStore, redactSensitiveText } = require("./privacy-settings.cjs");
const { SwechaAdapter, DEFAULT_SWECHA_URL } = require("./adapters/swecha-adapter.cjs");
const { LocalFilesAdapter } = require("./adapters/local-files-adapter.cjs");
const { AdapterRegistry } = require("./adapters/adapter-registry.cjs");

const TARGET_URL = process.env.VANIVERIFY_SWECHA_URL || DEFAULT_SWECHA_URL;
const isDev = process.env.VITE_DEV === "1";

const userDataPath = path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "VaniVerifyData");
app.setPath("userData", userDataPath);
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");

if (!process.env.VANIVERIFY_ALLOW_MULTI_INSTANCE && !app.requestSingleInstanceLock()) {
  app.quit();
}

const privacyStore = new PrivacySettingsStore(userDataPath);
const updateManager = new UpdateManager(app.getVersion());

let mainWin = null;
let swechaView = null;
let browserVisible = false;
let splitRatio = 0.45;
let running = false;
let paused = false;
let stopRequested = false;

let worker = null;
let workerReqId = 0;
const workerWaiters = new Map();
const decodeWaiters = new Map();

const registry = new AdapterRegistry();
const swechaAdapter = new SwechaAdapter({ targetUrl: TARGET_URL });
const localAdapter = new LocalFilesAdapter();
registry.register(swechaAdapter);
registry.register(localAdapter);

const state = {
  isRunning: false,
  isPaused: false,
  sourceId: "swecha",
  sourceLabel: "Swecha Corpus",
  status: "Ready",
  modelLabel: "Whisper Telugu Base (INT8 ONNX)",
  activeProvider: "cpu",
  record: "-",
  processed: 0,
  yes: 0,
  reviews: 0,
  noisy: 0,
  silent: 0,
  music: 0,
  other: 0,
  failed: 0,
  batches: 0,
  startedAt: null,
  source: "",
  detected: "",
  currentInspection: null,
  reviewQueue: [],
  sessionHistory: [],
  perf: null,
  logs: [],
};

function assertTrustedSender(event) {
  if (!mainWin || mainWin.isDestroyed()) throw new Error("UNAUTHORIZED_WINDOW");
  if (event.sender !== mainWin.webContents) {
    throw new Error("UNAUTHORIZED_IPC_SENDER");
  }
}

function appendLogFile(line) {
  try {
    fs.mkdirSync(privacyStore.logsDir, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(path.join(privacyStore.logsDir, `vaniverify-${day}.log`), line + "\n", "utf8");
  } catch {}
}

function emit(statusOverride) {
  if (statusOverride) state.status = statusOverride;
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send("runner:update", { ...state });
  }
}

function log(msg, statusOverride) {
  const safeMsg = redactSensitiveText(msg);
  const ts = new Date().toTimeString().slice(0, 8);
  const line = `[${ts}] ${safeMsg}`;
  state.logs.push(line);
  if (state.logs.length > 200) state.logs = state.logs.slice(-200);
  appendLogFile(line);
  emit(statusOverride || safeMsg);
}

async function recycleWorker() {
  if (worker) {
    const old = worker;
    worker = null;
    for (const w of workerWaiters.values()) {
      w.reject(new Error("WORKER_RECYCLED"));
    }
    workerWaiters.clear();
    await old.terminate().catch(() => {});
  }
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(path.join(__dirname, "inference-worker.cjs"));
  worker.on("message", (msg) => {
    if (msg.type === "log") {
      log(msg.text);
      return;
    }
    const w = workerWaiters.get(msg.id);
    if (!w) return;
    workerWaiters.delete(msg.id);
    if (msg.ok) w.resolve(msg.result);
    else w.reject(new Error(msg.error || "Worker error"));
  });
  worker.on("error", (err) => {
    for (const w of workerWaiters.values()) w.reject(err);
    workerWaiters.clear();
    worker = null;
  });
  worker.on("exit", (code) => {
    if (code !== 0) {
      for (const w of workerWaiters.values()) w.reject(new Error(`Inference worker exited (${code})`));
      workerWaiters.clear();
    }
    worker = null;
  });
  return worker;
}

async function callWorker(type, payload, transfer = []) {
  try {
    const w = ensureWorker();
    const id = ++workerReqId;
    return await new Promise((resolve, reject) => {
      workerWaiters.set(id, { resolve, reject });
      w.postMessage({ id, type, payload }, transfer);
    });
  } catch (err) {
    if (/WORKER_RECYCLE_REQUIRED|exited/i.test(err?.message || "")) {
      await recycleWorker();
    }
    throw err;
  }
}

function layoutSwechaView() {
  if (!mainWin || !swechaView || mainWin.isDestroyed()) return;
  const [w, h] = mainWin.getContentSize();
  if (browserVisible) {
    const clampedRatio = Math.max(0.32, Math.min(0.68, splitRatio));
    const leftW = Math.floor(w * clampedRatio);
    swechaView.setBounds({ x: leftW, y: 48, width: Math.max(240, w - leftW), height: Math.max(200, h - 48) });
  } else {
    swechaView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
  }
}

function isAllowedSwechaNavigation(urlStr) {
  try {
    const targetOrigin = new URL(TARGET_URL).origin;
    const u = new URL(urlStr);
    if (u.origin === targetOrigin) return true;
    if (u.protocol === "https:" && (u.hostname.endsWith(".swecha.org") || u.hostname === "swecha.org")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function createWindow() {
  const swechaSes = session.fromPartition("persist:swecha");
  swechaSes.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false); // Deny invasive browser permissions (mic/cam/geo/notifications)
  });

  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      if (details.url.startsWith("file://")) {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            "Content-Security-Policy": [
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob: data:; connect-src 'self';",
            ],
          },
        });
        return;
      }
      callback({ responseHeaders: details.responseHeaders });
    });
  }

  mainWin = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 920,
    minHeight: 620,
    backgroundColor: "#060b0f",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#081116",
      symbolColor: "#94a3b8",
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: isDev,
    },
  });

  mainWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWin.webContents.on("will-navigate", (event, navUrl) => {
    if (isDev && navUrl.startsWith("http://localhost:5173")) return;
    if (!isDev && navUrl.startsWith("file://")) return;
    event.preventDefault();
  });

  swechaView = new WebContentsView({
    webPreferences: {
      partition: "persist:swecha",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  swechaView.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  swechaView.webContents.on("will-navigate", (event, navUrl) => {
    if (!isAllowedSwechaNavigation(navUrl)) {
      event.preventDefault();
    }
  });

  swechaAdapter.setView(swechaView);
  mainWin.contentView.addChildView(swechaView);
  swechaView.webContents.loadURL(TARGET_URL).catch(() => {});
  layoutSwechaView();

  mainWin.on("resize", layoutSwechaView);
  mainWin.on("closed", () => {
    stopRequested = true;
    running = false;
    paused = false;
    recycleWorker().catch(() => {});
    mainWin = null;
    swechaView = null;
  });

  if (isDev) {
    mainWin.loadURL("http://localhost:5173");
  } else {
    mainWin.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
}

function decodeAudioInRenderer(arrayBuffer) {
  return new Promise((resolve, reject) => {
    if (!mainWin || mainWin.isDestroyed()) {
      reject(new Error("MAIN_WINDOW_CLOSED"));
      return;
    }
    const id = crypto.randomUUID();
    const timer = setTimeout(() => {
      decodeWaiters.delete(id);
      reject(new Error("AUDIO_DECODE_TIMEOUT"));
    }, 15000);
    decodeWaiters.set(id, { resolve, reject, timer });
    mainWin.webContents.send("audio:decode-request", {
      id,
      bytes: Buffer.from(arrayBuffer),
    });
  });
}

ipcMain.on("audio:decode-result", (event, { id, pcmBytes, error }) => {
  try {
    assertTrustedSender(event);
  } catch {
    return;
  }
  const w = decodeWaiters.get(id);
  if (!w) return;
  clearTimeout(w.timer);
  decodeWaiters.delete(id);
  if (error) {
    w.reject(new Error(error));
    return;
  }
  const u8 = pcmBytes instanceof Uint8Array ? pcmBytes : new Uint8Array(pcmBytes);
  const aligned = new Uint8Array(u8.byteLength);
  aligned.set(u8);
  w.resolve(new Float32Array(aligned.buffer));
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitWhilePaused() {
  while (paused && !stopRequested) {
    emit("Paused");
    await sleep(250);
  }
}

function pushHistoryEntry(item, optInDetails) {
  const entry = {
    id: item.id,
    ts: new Date().toISOString(),
    sourceId: state.sourceId,
    outcome: item.outcome,
    action: item.action,
    matchScore: item.matchScore ?? 0,
    wordErrorRate: item.comparison?.wordErrorRate ?? null,
    charErrorRate: item.comparison?.charErrorRate ?? null,
    totalMs: item.timings?.totalMs ?? 0,
    durationSec: item.vad?.durationSec ?? 0,
    reason: item.reason || "",
    ...(optInDetails ? { expected: item.expected, detected: item.transcript } : {}),
  };
  state.sessionHistory.unshift(entry);
  if (state.sessionHistory.length > 500) state.sessionHistory = state.sessionHistory.slice(0, 500);
}

async function runAutomation(opts = {}) {
  const settings = privacyStore.getSettings();
  const sourceId = opts.sourceId === "local-files" ? "local-files" : "swecha";
  const verificationMode = opts.verificationMode === "fast-verify" ? "fast-verify" : "verify";
  const qualityMode = ["AUTO", "FAST", "BALANCED", "ACCURACY"].includes(opts.qualityMode)
    ? opts.qualityMode
    : settings.defaultQualityMode;
  const strictness = ["lenient", "balanced", "strict"].includes(opts.strictness)
    ? opts.strictness
    : settings.defaultStrictness;
  const diagnosticMode = Boolean(process.env.VANIVERIFY_DIAGNOSTIC === "1");

  running = true;
  paused = false;
  stopRequested = false;

  Object.assign(state, {
    isRunning: true,
    isPaused: false,
    sourceId,
    sourceLabel: sourceId === "local-files" ? "Local Audio Files" : "Swecha Corpus",
    status: "Starting",
    record: "-",
    processed: 0,
    yes: 0,
    reviews: 0,
    noisy: 0,
    silent: 0,
    music: 0,
    other: 0,
    failed: 0,
    batches: 0,
    startedAt: Date.now(),
    source: "",
    detected: "",
  });
  emit();

  const adapter = registry.get(sourceId);
  const processedKeys = new Set();
  const recordRetries = new Map();
  let consecutiveEmpty = 0;
  let consecutiveSilent = 0;
  const recentPcmHashes = new Map();
  const recentTranscripts = [];

  try {
    const modelCheck = verifyModelInstallation({ checkHashes: false });
    if (!modelCheck.installed) {
      throw new Error("MODEL_NOT_INSTALLED: Open Model Manager to install or repair the Telugu Whisper ONNX model.");
    }

    const initRes = await callWorker("init", { mode: qualityMode });
    const modelCfg = initRes.modelCfg;
    state.modelLabel = modelCfg.primary.label;
    state.activeProvider = String(initRes.provider || "cpu").toUpperCase();
    log(`Engine ready: ${state.modelLabel} [${state.activeProvider}, mode=${qualityMode}, strictness=${strictness}]`, "Model Ready");

    if (sourceId === "swecha") {
      await swechaAdapter.ensureLoaded();
    }

    while (!stopRequested) {
      await waitWhilePaused();
      if (stopRequested) break;

      if (sourceId === "swecha") {
        const auth = await swechaAdapter.getAuthStatus();
        if (!auth.authenticated) {
          throw new Error("Please click 'Show Browser' and sign in to Swecha first.");
        }
        if (auth.cardCount === 0) {
          if (auth.noRecords) {
            log("No audio records needing proofreading right now.", "Completed");
            break;
          }
          if (auth.hasLoadBtn) {
            log("Loading batch...", "Loading Batch");
            await swechaAdapter.clickLoadBatch();
          }
          await sleep(1200);
          continue;
        }
      }

      const records = await adapter.discoverRecords();
      if (sourceId === "local-files" && records.every((r) => r.processed || !r.source)) {
        log("Local batch finished.", "Completed");
        break;
      }

      let prefetchedNext = null;

      for (let idx = 0; idx < records.length; idx++) {
        await waitWhilePaused();
        if (stopRequested) break;

        const rec = records[idx];
        if (rec.processed || !rec.source) continue;
        if (processedKeys.has(rec.id)) continue;

        state.record = `${rec.idx + 1} of ${records.length}`;
        state.source = rec.source;
        state.detected = "";
        emit(`Checking ${state.record}`);

        let fetchMs = 0;
        let audioBuf = null;
        const tFetch = performance.now();
        try {
          if (prefetchedNext && prefetchedNext.id === rec.id) {
            audioBuf = await prefetchedNext.promise;
          }
          if (!audioBuf) {
            audioBuf = await adapter.acquireAudio(rec, settings.maxRetries);
          }
          fetchMs = Math.round(performance.now() - tFetch);
        } catch (err) {
          if (err?.message === "EXPIRED_URL" && sourceId === "swecha") {
            log("Audio URL expired or session refreshed; reloading Swecha page...", "Refreshing Session");
            await swechaView.webContents.reload();
            await sleep(1500);
            break;
          }
          state.failed++;
          log(`Record ${rec.idx + 1}: Fetch error (${err.message})`, "Error");
          const tries = (recordRetries.get(rec.id) || 0) + 1;
          recordRetries.set(rec.id, tries);
          if (tries > settings.maxRetries) processedKeys.add(rec.id);
          continue;
        }

        // Safely prefetch next unprocessed record with null-fallback on error
        const nextRec = records[idx + 1];
        if (nextRec && !nextRec.processed && nextRec.source && (sourceId !== "swecha" || nextRec.audioSrc)) {
          prefetchedNext = {
            id: nextRec.id,
            promise: adapter.acquireAudio(nextRec, 1).catch(() => null),
          };
        } else {
          prefetchedNext = null;
        }

        const tDec = performance.now();
        let pcm;
        try {
          pcm = await decodeAudioInRenderer(audioBuf);
        } catch (err) {
          const tries = (recordRetries.get(rec.id) || 0) + 1;
          recordRetries.set(rec.id, tries);
          state.failed++;
          log(`Record ${rec.idx + 1}: Audio decode error (${err.message})`, "Decode Error");
          if (tries > settings.maxRetries) processedKeys.add(rec.id);
          continue;
        }
        const decodeMs = Math.round(performance.now() - tDec);
        const pcmBuffer = pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength);
        const pcmHash = crypto.createHash("sha1").update(Buffer.from(pcmBuffer)).digest("hex");

        if (recentPcmHashes.has(pcmHash) && recentPcmHashes.get(pcmHash) !== rec.source) {
          throw new Error("FAILURE_PROTECTION: Identical audio PCM detected across different sentences (stale audio acquisition).");
        }
        recentPcmHashes.set(pcmHash, rec.source);

        const verifyRes = await callWorker(
          "verify",
          {
            recordId: rec.id,
            pcmBuffer,
            expectedText: rec.source,
            modelId: modelCfg.primary.id,
            dtype: modelCfg.primary.dtype,
            strictness,
            verificationMode,
            qualityMode,
            bypassVad: false,
            fetchMs,
            decodeMs,
          },
          [pcmBuffer]
        );

        if (stopRequested || verifyRes.outcome === "CANCELLED") {
          log("Verification cancelled without modifying current record.", "Stopped");
          break;
        }

        state.perf = verifyRes.perf;
        state.detected = verifyRes.transcript || `(${verifyRes.outcome})`;

        // Keep ephemeral in-memory data URI preview (<= 2 MB) for Workspace playback without exposing remote tokens
        const audioPreviewBase64 =
          audioBuf && audioBuf.byteLength <= 2 * 1024 * 1024
            ? `data:audio/wav;base64,${Buffer.from(audioBuf).toString("base64")}`
            : null;

        state.currentInspection = {
          recordId: rec.id,
          idx: rec.idx,
          sourceId,
          expected: rec.source,
          detected: verifyRes.transcript || "",
          outcome: verifyRes.outcome,
          reason: verifyRes.reason,
          matchScore: verifyRes.matchScore,
          comparison: verifyRes.comparison,
          vad: verifyRes.vad,
          waveform: verifyRes.waveform || [],
          passUsed: verifyRes.passUsed,
          timings: verifyRes.timings,
          audioSrc: audioPreviewBase64,
          remoteAudioSrc: rec.audioSrc || null,
        };

        if (diagnosticMode) {
          log(`[DIAG] rec=${rec.idx + 1} outcome=${verifyRes.outcome} score=${verifyRes.matchScore} reason=${verifyRes.reason}`);
          processedKeys.add(rec.id);
          continue;
        }

        if (verifyRes.outcome === "CONFIRMED_SILENCE") {
          consecutiveSilent++;
          if (consecutiveSilent >= 5) {
            throw new Error("FAILURE_PROTECTION: 5 consecutive records classified silent. Paused to verify audio acquisition.");
          }
        } else {
          consecutiveSilent = 0;
        }

        if (!verifyRes.transcript && !["CONFIRMED_SILENCE", "CONFIRMED_NOISE", "CONFIRMED_MUSIC"].includes(verifyRes.outcome)) {
          consecutiveEmpty++;
          if (consecutiveEmpty >= 5) {
            throw new Error("FAILURE_PROTECTION: 5 consecutive empty transcripts. Paused to diagnose ASR pipeline.");
          }
        } else if (verifyRes.transcript) {
          consecutiveEmpty = 0;
          recentTranscripts.push(verifyRes.transcript);
          if (recentTranscripts.length > 4) recentTranscripts.shift();
          if (recentTranscripts.length >= 3 && recentTranscripts.every((t) => t === verifyRes.transcript)) {
            throw new Error("FAILURE_PROTECTION: Identical transcript repeated across 3 distinct sentences.");
          }
        }

        if (verifyRes.action === "error") {
          state.failed++;
          const tries = (recordRetries.get(rec.id) || 0) + 1;
          recordRetries.set(rec.id, tries);
          log(`Record ${rec.idx + 1}: ${verifyRes.outcome} — ${verifyRes.reason}`, "Error");
          if (tries > settings.maxRetries) {
            processedKeys.add(rec.id);
            state.reviewQueue.unshift({ ...state.currentInspection, status: "pending" });
            state.reviews = state.reviewQueue.length;
          }
          continue;
        }

        if (verifyRes.action === "review") {
          state.reviews++;
          state.processed++;
          processedKeys.add(rec.id);
          state.reviewQueue.unshift({ ...state.currentInspection, status: "pending" });
          pushHistoryEntry({ ...verifyRes, id: rec.id, expected: rec.source }, settings.optInDetailedHistory);
          log(`Record ${rec.idx + 1}: Sent to Review Queue [${verifyRes.outcome}] (${verifyRes.reason})`, "Review Needed");

          if (sourceId === "swecha" && settings.pauseOnMismatch) {
            paused = true;
            state.isPaused = true;
            emit("Paused for Review");
            await waitWhilePaused();
          }
          continue;
        }

        // Apply confirmed automated decision ("yes" or "skip" [silent/noisy/music])
        const applied = await adapter.applyDecision(rec, {
          action: verifyRes.action,
          skipReason: verifyRes.skipReason,
        });
        if (!applied.ok) {
          state.failed++;
          log(`Record ${rec.idx + 1}: Action not confirmed (${applied.error})`, "Error");
          state.reviewQueue.unshift({ ...state.currentInspection, status: "pending", reason: applied.error });
          state.reviews = state.reviewQueue.length;
          processedKeys.add(rec.id);
          continue;
        }

        processedKeys.add(rec.id);
        state.processed++;
        if (verifyRes.action === "yes") {
          state.yes++;
          log(`Record ${rec.idx + 1}: Yes [${verifyRes.timings.totalMs}ms, score ${Math.round((verifyRes.matchScore || 0) * 100)}%]`, "Running");
        } else {
          const sr = verifyRes.skipReason;
          if (sr && Object.prototype.hasOwnProperty.call(state, sr)) state[sr]++;
          log(`Record ${rec.idx + 1}: Skipped [${sr}] (${verifyRes.outcome})`, "Running");
        }
        pushHistoryEntry({ ...verifyRes, id: rec.id, expected: rec.source }, settings.optInDetailedHistory);
      }

      if (stopRequested) break;
      if (sourceId === "local-files") {
        log("All imported local audio records processed.", "Completed");
        break;
      }

      const batchStep = await swechaAdapter.advanceOrSubmitBatch(settings.autoSubmitBatches);
      if (batchStep.action === "next" || batchStep.action === "jumped") {
        await sleep(350);
        continue;
      }
      if (batchStep.action === "submit") {
        if (batchStep.submitted) {
          processedKeys.clear();
          state.batches++;
          log(`Batch #${state.batches} submission confirmed! Loading next batch...`, "Submitted Batch");
          await sleep(2500);
        } else {
          log(`Batch submission not confirmed (${batchStep.error || "timeout"}); waiting safely...`, "Submission Check");
          await sleep(1500);
        }
        continue;
      }
      if (batchStep.action === "submit-paused") {
        log("Batch ready to submit (auto-submit disabled in Settings).", "Paused");
        paused = true;
        state.isPaused = true;
        await waitWhilePaused();
        continue;
      }
      await sleep(1000);
    }

    if (stopRequested) log("Stopped.", "Stopped");
  } catch (err) {
    log(`Error: ${err.message || err}`, "Error");
  } finally {
    running = false;
    paused = false;
    state.isRunning = false;
    state.isPaused = false;
    emit();

    if (updateManager.pendingInstall) {
      log("Verification stopped; launching deferred verified update...", "Updating");
      try {
        const res = updateManager.installDownloadedUpdate({ isBusy: false });
        if (res.launched) setTimeout(() => app.quit(), 400);
      } catch (e) {
        log(`Deferred update error: ${e.message}`, "Error");
      }
    }
  }
}

// ---------- IPC Handlers (Strict Sender & Payload Validation) ----------
ipcMain.handle("app:info", (event) => {
  assertTrustedSender(event);
  return {
    name: "VaniVerify",
    version: app.getVersion(),
    edition: updateManager.edition,
    license: "MIT",
    repository: "https://github.com/Nimbuuuuu/VaniVerify",
    privacy: privacyStore.getStorageInfo(),
  };
});

ipcMain.handle("update:check", async (event) => {
  assertTrustedSender(event);
  return updateManager.checkForUpdate();
});

ipcMain.handle("update:download", async (event) => {
  assertTrustedSender(event);
  return updateManager.downloadVerifiedUpdate((p) => {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send("update:progress", p);
  });
});

ipcMain.handle("update:cancel", (event) => {
  assertTrustedSender(event);
  updateManager.cancelDownload();
  return { ok: true };
});

ipcMain.handle("update:install", (event) => {
  assertTrustedSender(event);
  const res = updateManager.installDownloadedUpdate({ isBusy: running });
  if (res.launched) {
    setTimeout(() => app.quit(), 400);
  }
  return res;
});

ipcMain.handle("update:open-release", async (event) => {
  assertTrustedSender(event);
  const url = updateManager.latestRelease?.releaseUrl || GITHUB_RELEASES_PAGE;
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle("hw:profile", async (event) => {
  assertTrustedSender(event);
  const hw = await getHardwareProfile();
  const cfg = selectModelConfig(hw, privacyStore.getSettings().defaultQualityMode);
  const gpuLabel = hw.primaryGpu ? `${hw.primaryGpu.name} (${hw.primaryGpu.dedicatedVramGb} GB)` : `CPU (${hw.totalRamGb} GB RAM)`;
  return {
    summary: `${gpuLabel} -> ${cfg.primary.label} [${hw.activeProvider.toUpperCase()}]`,
    hw,
    modelCfg: cfg,
  };
});

ipcMain.handle("hw:rerun", async (event) => {
  assertTrustedSender(event);
  const hw = await rerunHardwareDetection();
  const cfg = selectModelConfig(hw, privacyStore.getSettings().defaultQualityMode);
  state.activeProvider = String(hw.activeProvider || "cpu").toUpperCase();
  emit();
  return { hw, modelCfg: cfg };
});

ipcMain.handle("model:status", (event) => {
  assertTrustedSender(event);
  return {
    manifest: {
      modelId: manifest.modelId,
      version: manifest.version,
      license: manifest.license,
      upstreamRepo: manifest.upstreamRepo,
      sizeMb: Math.round(manifest.totalBytes / (1024 * 1024)),
    },
    status: verifyModelInstallation({ checkHashes: false }),
  };
});

ipcMain.handle("model:install", async (event) => {
  assertTrustedSender(event);
  return installOrRepairTeluguModel((p) => {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send("model:progress", p);
  });
});

ipcMain.handle("privacy:get", (event) => {
  assertTrustedSender(event);
  return { settings: privacyStore.getSettings(), storage: privacyStore.getStorageInfo() };
});

ipcMain.handle("privacy:update", (event, patch) => {
  assertTrustedSender(event);
  return privacyStore.updateSettings(patch);
});

ipcMain.handle("privacy:clear-logs", (event) => {
  assertTrustedSender(event);
  state.logs = [];
  emit();
  return privacyStore.clearLogs();
});

ipcMain.handle("privacy:clear-temp", (event) => {
  assertTrustedSender(event);
  if (state.currentInspection) state.currentInspection.waveform = [];
  emit();
  return privacyStore.clearTempAudio();
});

ipcMain.handle("privacy:clear-sessions", async (event, confirmed) => {
  assertTrustedSender(event);
  if (confirmed !== true) {
    throw new Error("EXPLICIT_CONFIRMATION_REQUIRED");
  }
  const ses = session.fromPartition("persist:swecha");
  await ses.clearStorageData();
  await swechaView?.webContents?.loadURL(TARGET_URL).catch(() => {});
  return { ok: true };
});

ipcMain.handle("privacy:reset-prefs", (event) => {
  assertTrustedSender(event);
  state.sessionHistory = [];
  emit();
  return privacyStore.clearPreferences();
});

ipcMain.handle("browser:toggle", (event, payload) => {
  assertTrustedSender(event);
  browserVisible = typeof payload === "boolean" ? payload : Boolean(payload?.show);
  if (typeof payload?.splitRatio === "number") splitRatio = payload.splitRatio;
  layoutSwechaView();
  return { browserVisible, splitRatio };
});

ipcMain.handle("browser:resize", (event, ratio) => {
  assertTrustedSender(event);
  if (typeof ratio === "number" && Number.isFinite(ratio)) {
    splitRatio = Math.max(0.32, Math.min(0.68, ratio));
    layoutSwechaView();
  }
  return splitRatio;
});

ipcMain.handle("local:import-manifest", async (event) => {
  assertTrustedSender(event);
  const res = await dialog.showOpenDialog(mainWin, {
    title: "Import Expected Transcripts (CSV or JSON)",
    filters: [{ name: "Manifest Files", extensions: ["csv", "json"] }],
    properties: ["openFile"],
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true, records: localAdapter.records };
  const records = localAdapter.loadFromManifest(res.filePaths[0]);
  return { canceled: false, count: records.length, records };
});

ipcMain.handle("local:import-audio", async (event) => {
  assertTrustedSender(event);
  const res = await dialog.showOpenDialog(mainWin, {
    title: "Select Local Audio Files",
    filters: [{ name: "Audio Files", extensions: ["wav", "mp3", "ogg", "m4a", "flac", "webm"] }],
    properties: ["openFile", "multiSelections"],
  });
  if (res.canceled || !res.filePaths.length) return { canceled: true, records: localAdapter.records };
  const existingMap = {};
  for (const r of localAdapter.records) existingMap[r.fileName] = r.source;
  const records = localAdapter.loadStandaloneFiles(res.filePaths, existingMap);
  return { canceled: false, count: records.length, records };
});

ipcMain.handle("local:records", (event) => {
  assertTrustedSender(event);
  return localAdapter.records;
});

ipcMain.handle("local:clear", (event) => {
  assertTrustedSender(event);
  localAdapter.clearRecords();
  return { ok: true };
});

ipcMain.handle("history:export", async (event, payload) => {
  assertTrustedSender(event);
  const format = payload?.format === "csv" ? "csv" : "json";
  const rows = Array.isArray(payload?.rows) ? payload.rows : state.sessionHistory;
  const res = await dialog.showSaveDialog(mainWin, {
    title: `Export Verification Results (${format.toUpperCase()})`,
    defaultPath: `vaniverify-results.${format}`,
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  if (format === "json") {
    fs.writeFileSync(res.filePath, JSON.stringify(rows, null, 2), "utf8");
  } else {
    const header = "id,ts,sourceId,outcome,action,matchScore,wordErrorRate,charErrorRate,totalMs,durationSec,reason";
    const lines = rows.map((r) =>
      [r.id, r.ts, r.sourceId, r.outcome, r.action, r.matchScore, r.wordErrorRate, r.charErrorRate, r.totalMs, r.durationSec, `"${String(r.reason || "").replace(/"/g, '""')}"`].join(",")
    );
    fs.writeFileSync(res.filePath, [header, ...lines].join("\n"), "utf8");
  }
  return { canceled: false, filePath: res.filePath };
});

ipcMain.handle("runner:state", (event) => {
  assertTrustedSender(event);
  return { ...state };
});

ipcMain.handle("runner:start", (event, opts) => {
  assertTrustedSender(event);
  if (running) return { ok: false, error: "Verification already running" };
  runAutomation(opts || {});
  return { ok: true };
});

ipcMain.handle("runner:pause", (event) => {
  assertTrustedSender(event);
  if (!running) return { ok: false };
  paused = true;
  state.isPaused = true;
  emit("Paused");
  return { ok: true };
});

ipcMain.handle("runner:resume", (event) => {
  assertTrustedSender(event);
  if (!running) return { ok: false };
  paused = false;
  state.isPaused = false;
  emit("Resumed");
  return { ok: true };
});

ipcMain.handle("runner:stop", (event) => {
  assertTrustedSender(event);
  if (!stopRequested) {
    stopRequested = true;
    paused = false;
    callWorker("cancel", {}).catch(() => {});
    log("Stopping cleanly...", "Stopping");
  }
  return { ok: true };
});

ipcMain.handle("review:resolve", async (event, payload) => {
  assertTrustedSender(event);
  const { recordId, decision, skipReason } = payload || {};
  const item = state.reviewQueue.find((r) => r.recordId === recordId);
  if (!item) return { ok: false, error: "Review item not found" };

  if (decision === "yes" || decision === "skip") {
    const adapter = registry.get(item.sourceId || "swecha");
    const rec = {
      id: item.recordId,
      idx: item.idx,
      audioSrc: item.remoteAudioSrc || "",
      source: item.expected,
    };
    const res = await adapter.applyDecision(rec, { action: decision, skipReason });
    if (!res.ok) return res;
    if (decision === "yes") state.yes++;
    else if (skipReason && Object.prototype.hasOwnProperty.call(state, skipReason)) state[skipReason]++;
  }

  state.reviewQueue = state.reviewQueue.filter((r) => r.recordId !== recordId);
  state.reviews = state.reviewQueue.length;
  emit();
  return { ok: true };
});

app.whenReady().then(createWindow);
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

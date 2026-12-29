/**
 * Adaptive ONNX Whisper Model Manager with Manifest Verification, Recovery & Quality Profiles.
 */
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const { execFile } = require("child_process");
const { promisify } = require("util");
const manifest = require("./model-manifest.json");

const execFileAsync = promisify(execFile);

const MODES = ["AUTO", "FAST", "BALANCED", "ACCURACY"];

function getWritableModelCacheRoot() {
  const root = path.join(process.env.LOCALAPPDATA || os.homedir(), "VaniVerifyData", "models");
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function resolveTeluguModelDir() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, "models", manifest.localDirName) : "",
    path.join(getWritableModelCacheRoot(), manifest.localDirName),
    path.resolve(__dirname, "..", "models", manifest.localDirName),
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "onnx", "encoder_model_quantized.onnx")) &&
        fs.existsSync(path.join(c, "onnx", "decoder_model_merged_quantized.onnx"))) {
      return c;
    }
  }
  return path.join(getWritableModelCacheRoot(), manifest.localDirName);
}

function sha256FileSync(filePath) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      h.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return h.digest("hex");
}

function verifyModelInstallation({ checkHashes = false } = {}) {
  const dir = resolveTeluguModelDir();
  if (!fs.existsSync(dir)) {
    return { installed: false, valid: false, modelDir: dir, missingFiles: manifest.files.map((f) => f.file), mismatchedFiles: [] };
  }
  const missingFiles = [];
  const mismatchedFiles = [];
  for (const entry of manifest.files) {
    const fp = path.join(dir, ...entry.file.split("/"));
    if (!fs.existsSync(fp)) {
      missingFiles.push(entry.file);
      continue;
    }
    const stat = fs.statSync(fp);
    if (stat.size !== entry.size) {
      mismatchedFiles.push({ file: entry.file, reason: `size ${stat.size} != ${entry.size}` });
      continue;
    }
    if (checkHashes && entry.sha256 && entry.sha256.length === 64) {
      const actual = sha256FileSync(fp);
      if (actual !== entry.sha256) {
        mismatchedFiles.push({ file: entry.file, reason: "sha256 mismatch" });
      }
    }
  }
  return {
    installed: missingFiles.length === 0,
    valid: missingFiles.length === 0 && mismatchedFiles.length === 0,
    modelDir: dir,
    missingFiles,
    mismatchedFiles,
  };
}

async function installOrRepairTeluguModel(onProgress) {
  const targetParent = getWritableModelCacheRoot();
  const targetDir = path.join(targetParent, manifest.localDirName);
  const zipDest = path.join(os.tmpdir(), "vaniverify-model-whisper-telugu-base.zip");

  onProgress?.({ stage: "downloading", pct: 0, message: `Downloading ${manifest.modelId}...` });
  const res = await fetch(manifest.archiveUrl);
  if (!res.ok) {
    throw new Error(`Model archive download failed (HTTP ${res.status}). Download ${manifest.archiveUrl} manually or use the standard offline installer.`);
  }
  const total = Number(res.headers.get("content-length") || 0);
  let received = 0;
  let lastPct = -1;
  const reader = Readable.fromWeb(res.body);
  reader.on("data", (chunk) => {
    received += chunk.length;
    if (total > 0) {
      const pct = Math.min(90, Math.round((received / total) * 90));
      if (pct !== lastPct) {
        lastPct = pct;
        onProgress?.({ stage: "downloading", pct, received, total });
      }
    }
  });
  await pipeline(reader, fs.createWriteStream(zipDest));

  onProgress?.({ stage: "extracting", pct: 92, message: "Extracting verified ONNX weights..." });
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  fs.mkdirSync(targetDir, { recursive: true });
  if (process.platform === "win32") {
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-Command", `Expand-Archive -LiteralPath '${zipDest.replace(/'/g, "''")}' -DestinationPath '${targetParent.replace(/'/g, "''")}' -Force`],
      { windowsHide: true, timeout: 120000 }
    );
  }
  fs.rmSync(zipDest, { force: true });

  onProgress?.({ stage: "verifying", pct: 96, message: "Verifying file integrity..." });
  const check = verifyModelInstallation({ checkHashes: true });
  if (!check.valid) {
    throw new Error(`Model integrity verification failed: ${JSON.stringify(check.missingFiles.concat(check.mismatchedFiles))}`);
  }
  onProgress?.({ stage: "ready", pct: 100, message: "Model installed and verified." });
  return check;
}

const MODEL_CATALOG = {
  "vasista22/whisper-telugu-base": {
    id: resolveTeluguModelDir(),
    repoId: "vasista22/whisper-telugu-base",
    label: "Whisper Telugu Base (INT8 ONNX)",
    sizeMb: Math.round(manifest.totalBytes / (1024 * 1024)),
    minRamGb: 2,
    minVramGb: 0,
    dtype: "q8",
    teluguQuality: "high",
    license: manifest.license,
  },
};

function selectModelConfig(hwProfile, mode = "AUTO") {
  const normMode = MODES.includes(String(mode).toUpperCase())
    ? String(mode).toUpperCase()
    : "AUTO";

  const ramGb = hwProfile?.totalRamGb || 8;
  const threads = hwProfile?.logicalThreads || 4;

  // Profile-driven decoding & two-pass settings
  let effectiveMode = normMode;
  if (normMode === "AUTO") {
    if (ramGb < 6 || threads <= 4) effectiveMode = "FAST";
    else effectiveMode = "BALANCED";
  }

  const profileTuning = {
    FAST: { pass1Beams: 1, allowSecondPass: false, timeoutMs: 35000 },
    BALANCED: { pass1Beams: 1, allowSecondPass: true, timeoutMs: 45000 },
    ACCURACY: { pass1Beams: 2, allowSecondPass: true, timeoutMs: 65000 },
  }[effectiveMode];

  const resolvedId = resolveTeluguModelDir();
  const primary = {
    ...MODEL_CATALOG["vasista22/whisper-telugu-base"],
    id: resolvedId,
    tuning: profileTuning,
  };

  return {
    mode: normMode,
    effectiveMode,
    primary,
    tuning: profileTuning,
  };
}

module.exports = {
  MODES,
  MODEL_CATALOG,
  manifest,
  getWritableModelCacheRoot,
  resolveTeluguModelDir,
  verifyModelInstallation,
  installOrRepairTeluguModel,
  selectModelConfig,
};

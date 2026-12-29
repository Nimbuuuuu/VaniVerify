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
const { version: appVersion } = require("../package.json");

const execFileAsync = promisify(execFile);

const MODES = ["AUTO", "FAST", "BALANCED", "ACCURACY"];

function getWritableModelCacheRoot() {
  const root = path.join(process.env.LOCALAPPDATA || os.homedir(), "VaniVerifyData", "models");
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function modelCandidates() {
  return [
    process.resourcesPath ? path.join(process.resourcesPath, "models", manifest.localDirName) : "",
    path.join(getWritableModelCacheRoot(), manifest.localDirName),
    path.resolve(__dirname, "..", "models", manifest.localDirName),
  ].filter(Boolean);
}

function resolveTeluguModelDir() {
  const candidates = modelCandidates();
  return candidates.find(dir => checkModelDir(dir, false).valid) ||
    candidates.find(dir => fs.existsSync(dir)) || path.join(getWritableModelCacheRoot(), manifest.localDirName);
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

function checkModelDir(dir, checkHashes = false) {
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
    if (checkHashes) {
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

function verifyModelInstallation({ checkHashes = false } = {}) {
  const candidates = modelCandidates();
  const checks = [];
  for (const dir of candidates) { const check = checkModelDir(dir, checkHashes); if (check.valid) return check; checks.push(check); }
  return checks.find(c => c.valid) || checks.find(c => c.installed) ||
    checkModelDir(path.join(getWritableModelCacheRoot(), manifest.localDirName), checkHashes);
}

const archiveName = manifest.archiveName;
function getModelArchiveUrls({ version = appVersion, mirrorUrls = manifest.backupArchiveUrls || [], envMirror = process.env.VANIVERIFY_MODEL_MIRROR_URL } = {}) {
  const mirrors = [...mirrorUrls, envMirror].filter(value => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.host === "huggingface.co" && !url.username && !url.password &&
        url.pathname.includes("/resolve/") && url.pathname.endsWith("/" + archiveName);
    } catch { return false; }
  });
  return [...new Set([
    `https://github.com/Nimbuuuuu/VaniVerify/releases/download/v${version}/${archiveName}`,
    "https://github.com/Nimbuuuuu/VaniVerify/releases/latest/download/" + archiveName,
    manifest.archiveUrl,
    ...mirrors,
  ])];
}

async function importModelArchive(archivePath, onProgress) {
  const root = getWritableModelCacheRoot();
  const target = path.join(root, manifest.localDirName);
  const staging = fs.mkdtempSync(path.join(root, ".model-install-"));
  let backup = null;
  try {
    onProgress?.({ stage: "extracting", pct: 92, message: "Extracting local model archive..." });
    const listing = await execFileAsync(process.platform === "win32" ? "tar.exe" : "unzip", process.platform === "win32" ? ["-tf", archivePath] : ["-Z1", archivePath], { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
    const files = new Set(manifest.files.map(f => f.file));
    for (const raw of listing.stdout.split(/\r?\n/).filter(Boolean)) {
      const name = raw.replace(/^\.\//, "").replace(new RegExp("^" + manifest.localDirName + "/"), "");
      if (name === "" || name === "onnx/") continue;
      if (!files.has(name)) throw new Error("Unexpected file path in model archive: " + raw);
    }
    // Use OS archive tooling and an isolated staging directory. Never replace a working model before checking all files.
    if (process.platform === "win32") {
      await execFileAsync("tar.exe", ["-xf", archivePath, "-C", staging], { windowsHide: true, timeout: 180000 });
    } else {
      await execFileAsync("unzip", ["-q", archivePath, "-d", staging], { timeout: 180000 });
    }
    const modelDir = fs.existsSync(path.join(staging, manifest.localDirName)) ? path.join(staging, manifest.localDirName) : staging;
    onProgress?.({ stage: "verifying", pct: 96, message: "Checking all model file hashes..." });
    const check = checkModelDir(modelDir, true);
    if (!check.valid) throw new Error("Model archive integrity check failed: " + JSON.stringify(check.missingFiles.concat(check.mismatchedFiles)));
    // Copy only manifest files, not other files supplied by the archive.
    const prepared = fs.mkdtempSync(path.join(root, ".model-ready-"));
    try {
      for (const entry of manifest.files) {
        const out = path.join(prepared, entry.file);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.copyFileSync(path.join(modelDir, entry.file), out);
      }
      if (fs.existsSync(target)) {
        backup = path.join(root, ".model-backup-" + crypto.randomUUID());
        fs.renameSync(target, backup);
      }
      try { fs.renameSync(prepared, target); }
      catch (error) { if (backup && !fs.existsSync(target)) { fs.renameSync(backup, target); backup = null; } throw error; }
      if (backup) { fs.rmSync(backup, { recursive: true, force: true }); backup = null; }
    } finally {
      if (fs.existsSync(prepared)) fs.rmSync(prepared, { recursive: true, force: true });
    }
    onProgress?.({ stage: "ready", pct: 100, message: "Model installed and verified." });
    return checkModelDir(target, false);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

let installInFlight = null;
async function installOrRepairTeluguModel(onProgress, options = {}) {
  if (installInFlight) return installInFlight;
  installInFlight = (async () => {
    if (options.archivePath) return importModelArchive(options.archivePath, onProgress);
    const existing = verifyModelInstallation({ checkHashes: true });
    if (existing.valid) { onProgress?.({ stage: "ready", pct: 100, message: "Existing model verified." }); return existing; }
    const localArchives = [
      path.join(path.dirname(process.execPath), archiveName),
      path.resolve(__dirname, "..", "release", archiveName),
      path.join(os.homedir(), "Downloads", archiveName),
    ];
    const errors = [];
    for (const file of localArchives) {
      if (!fs.existsSync(file)) continue;
      try { return await importModelArchive(file, onProgress); }
      catch (err) { errors.push("Local archive: " + err.message); }
    }
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "vaniverify-model-"));
    const zipDest = path.join(folder, archiveName);
    try {
      for (const url of getModelArchiveUrls()) {
        if (options.signal?.aborted) throw new Error("CANCELLED");
        try {
          const host = new URL(url).hostname;
          onProgress?.({ stage: "downloading", pct: 0, message: `Downloading the verified model from ${host}...` });
          const res = await fetch(url, { signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(1800000)]) : AbortSignal.timeout(1800000) });
          if (!res.ok) { await res.body?.cancel(); throw new Error("HTTP " + res.status); }
          if (!res.body) throw new Error("Empty model download");
          const total = Number(res.headers.get("content-length") || 0);
          let received = 0, lastPct = -1;
          const reader = Readable.fromWeb(res.body);
          reader.on("data", chunk => {
            received += chunk.length;
            if (received > manifest.totalBytes * 2) reader.destroy(new Error("Model archive exceeds allowed size"));
            if (total > 0) {
              const pct = Math.min(90, Math.round(received / total * 90));
              if (pct !== lastPct) { lastPct = pct; onProgress?.({ stage: "downloading", pct, received, total }); }
            }
          });
          await pipeline(reader, fs.createWriteStream(zipDest), { signal: options.signal });
          return await importModelArchive(zipDest, onProgress);
        } catch (err) {
          if (options.signal?.aborted) throw err;
          errors.push(new URL(url).hostname + ": " + err.message);
          fs.rmSync(zipDest, { force: true });
        }
      }
      throw new Error("Model archive unavailable (" + errors.join("; ") + "). Use Import Model ZIP with " + archiveName + ", or install the full offline edition. Fast Verify does not require this model.");
    } finally { fs.rmSync(folder, { recursive: true, force: true }); }
  })();
  try { return await installInFlight; } finally { installInFlight = null; }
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
  checkModelDir,
  importModelArchive,
  getModelArchiveUrls,
  installOrRepairTeluguModel,
  selectModelConfig,
};

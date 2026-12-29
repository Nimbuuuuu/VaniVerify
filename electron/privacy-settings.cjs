/**
 * Privacy-first user settings, local storage inventory, and explicit data-clearing controls.
 * Never stores hardware fingerprints, browser credentials, raw audio, or license tokens.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const DEFAULT_SETTINGS = {
  autoCheckUpdates: true,
  defaultQualityMode: "AUTO",
  defaultStrictness: "balanced",
  defaultVerificationMode: "fast-verify",
  maxRetries: 2,
  optInDetailedHistory: false,
  autoSubmitBatches: true,
  batchLimit: 0,
  autoMarkNo: true,
  onboardingCompleted: false,
};

const NETWORK_DESTINATIONS = [
  {
    host: "corpus.swecha.org",
    purpose: "Official Swecha Corpus website login, record loading, audio retrieval, and user-approved submissions (only when using Swecha mode).",
  },
  {
    host: "api.github.com / github.com/Nimbuuuuu/VaniVerify",
    purpose: "Checks for new open-source VaniVerify releases and downloads verified installer updates (can be disabled in Settings).",
  },
  {
    host: "huggingface.co",
    purpose: "Used only on demand if a lightweight build needs to download the open-source Telugu Whisper ONNX model; zero audio or text is sent.",
  },
];

function sanitizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const qualityModes = new Set(["AUTO", "FAST", "BALANCED", "ACCURACY"]);
  const strictModes = new Set(["lenient", "balanced", "strict"]);
  const verModes = new Set(["verify", "fast-verify"]);

  return {
    autoCheckUpdates: typeof input.autoCheckUpdates === "boolean" ? input.autoCheckUpdates : DEFAULT_SETTINGS.autoCheckUpdates,
    defaultQualityMode: qualityModes.has(String(input.defaultQualityMode).toUpperCase())
      ? String(input.defaultQualityMode).toUpperCase()
      : DEFAULT_SETTINGS.defaultQualityMode,
    defaultStrictness: strictModes.has(String(input.defaultStrictness))
      ? String(input.defaultStrictness)
      : DEFAULT_SETTINGS.defaultStrictness,
    defaultVerificationMode: verModes.has(String(input.defaultVerificationMode))
      ? String(input.defaultVerificationMode)
      : DEFAULT_SETTINGS.defaultVerificationMode,
    maxRetries: Math.max(0, Math.min(5, Number.isFinite(Number(input.maxRetries)) ? Math.round(Number(input.maxRetries)) : DEFAULT_SETTINGS.maxRetries)),
    optInDetailedHistory: Boolean(input.optInDetailedHistory),
    autoSubmitBatches: typeof input.autoSubmitBatches === "boolean" ? input.autoSubmitBatches : DEFAULT_SETTINGS.autoSubmitBatches,
    batchLimit: Math.max(0, Math.min(100000, Number.isFinite(Number(input.batchLimit)) ? Math.floor(Number(input.batchLimit)) : 0)),
    autoMarkNo: typeof input.autoMarkNo === "boolean" ? input.autoMarkNo : DEFAULT_SETTINGS.autoMarkNo,
    onboardingCompleted: Boolean(input.onboardingCompleted),
  };
}

class PrivacySettingsStore {
  constructor(userDataDir) {
    this.userDataDir = userDataDir;
    this.settingsPath = path.join(userDataDir, "settings.json");
    this.historyPath = path.join(userDataDir, "session-history.json");
    this.logsDir = path.join(userDataDir, "logs");
    this.tempAudioDir = path.join(userDataDir, "temp-audio");
    this.modelsDir = path.join(userDataDir, "models");
    this.settings = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.settingsPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
        return sanitizeSettings(parsed);
      }
    } catch {}
    return { ...DEFAULT_SETTINGS };
  }

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch) {
    this.settings = sanitizeSettings({ ...this.settings, ...(patch || {}) });
    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.writeFileSync(this.settingsPath, JSON.stringify(this.settings, null, 2), "utf8");
    return this.getSettings();
  }

  clearPreferences() {
    this.settings = { ...DEFAULT_SETTINGS };
    if (fs.existsSync(this.settingsPath)) {
      fs.rmSync(this.settingsPath, { force: true });
    }
    if (fs.existsSync(this.historyPath)) {
      fs.rmSync(this.historyPath, { force: true });
    }
    return this.getSettings();
  }

  clearLogs() {
    let removed = 0;
    if (fs.existsSync(this.logsDir)) {
      for (const f of fs.readdirSync(this.logsDir)) {
        fs.rmSync(path.join(this.logsDir, f), { recursive: true, force: true });
        removed++;
      }
    }
    return { ok: true, removed };
  }

  clearTempAudio() {
    let removed = 0;
    for (const dir of [this.tempAudioDir, os.tmpdir()]) {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) {
        if (dir === this.tempAudioDir || /^vaniverify-audio-/i.test(f)) {
          fs.rmSync(path.join(dir, f), { recursive: true, force: true });
          removed++;
        }
      }
    }
    return { ok: true, removed };
  }

  getStorageInfo() {
    return {
      userDataDir: this.userDataDir,
      settingsPath: this.settingsPath,
      historyPath: this.historyPath,
      logsDir: this.logsDir,
      tempAudioDir: this.tempAudioDir,
      modelsDir: this.modelsDir,
      networkDestinations: NETWORK_DESTINATIONS,
    };
  }
}

function redactSensitiveText(text) {
  return String(text || "")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:token|sig|signature|auth|key|password|secret|cookie|expires|Key-Pair-Id)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/gi, "$1?[REDACTED_QUERY]");
}

module.exports = {
  DEFAULT_SETTINGS,
  NETWORK_DESTINATIONS,
  PrivacySettingsStore,
  sanitizeSettings,
  redactSensitiveText,
};

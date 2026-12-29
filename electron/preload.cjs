/** Restricted Electron Preload Bridge (zero commercial license/HWID APIs) */
const { contextBridge, ipcRenderer } = require("electron");

function onChannel(channel, cb) {
  const fn = (_, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
}

contextBridge.exposeInMainWorld("vani", {
  getAppInfo: () => ipcRenderer.invoke("app:info"),
  checkUpdate: () => ipcRenderer.invoke("update:check"),
  downloadUpdate: () => ipcRenderer.invoke("update:download"),
  cancelUpdateDownload: () => ipcRenderer.invoke("update:cancel"),
  installUpdate: () => ipcRenderer.invoke("update:install"),
  openExternalRelease: () => ipcRenderer.invoke("update:open-release"),
  onUpdateProgress: (cb) => onChannel("update:progress", cb),

  getHardware: () => ipcRenderer.invoke("hw:profile"),
  rerunHardware: () => ipcRenderer.invoke("hw:rerun"),
  getModelStatus: () => ipcRenderer.invoke("model:status"),
  installModel: () => ipcRenderer.invoke("model:install"),
  importModel: () => ipcRenderer.invoke("model:import"),
  onModelProgress: (cb) => onChannel("model:progress", cb),

  getPrivacySettings: () => ipcRenderer.invoke("privacy:get"),
  updatePrivacySettings: (patch) => ipcRenderer.invoke("privacy:update", patch),
  clearLogs: () => ipcRenderer.invoke("privacy:clear-logs"),
  clearTempAudio: () => ipcRenderer.invoke("privacy:clear-temp"),
  clearSessions: (confirm) => ipcRenderer.invoke("privacy:clear-sessions", confirm),
  resetPreferences: () => ipcRenderer.invoke("privacy:reset-prefs"),

  toggleBrowser: (show, splitRatio) => ipcRenderer.invoke("browser:toggle", { show, splitRatio }),
  resizeBrowser: (splitRatio) => ipcRenderer.invoke("browser:resize", splitRatio),

  importLocalManifest: () => ipcRenderer.invoke("local:import-manifest"),
  importLocalAudioFiles: () => ipcRenderer.invoke("local:import-audio"),
  getLocalRecords: () => ipcRenderer.invoke("local:records"),
  clearLocalRecords: () => ipcRenderer.invoke("local:clear"),
  exportResults: (format, rows) => ipcRenderer.invoke("history:export", { format, rows }),

  startRunner: (opts) => ipcRenderer.invoke("runner:start", opts),
  pauseRunner: () => ipcRenderer.invoke("runner:pause"),
  resumeRunner: () => ipcRenderer.invoke("runner:resume"),
  stopRunner: () => ipcRenderer.invoke("runner:stop"),
  getState: () => ipcRenderer.invoke("runner:state"),
  onRunnerUpdate: (cb) => onChannel("runner:update", cb),

  getAudioPreview: (id) => ipcRenderer.invoke("audio:preview", id),
  onDecodeRequest: (cb) => onChannel("audio:decode-request", cb),
  sendDecodedPcm: (id, pcmBytes, error) => {
    ipcRenderer.send("audio:decode-result", { id, pcmBytes, error });
  },
});

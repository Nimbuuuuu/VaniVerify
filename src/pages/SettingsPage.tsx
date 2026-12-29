import { useEffect, useState } from "react";
import { RefreshCw, Download, ShieldCheck, Trash2, ExternalLink, AlertTriangle } from "lucide-react";
import type { PrivacySettings, StorageInfo, UpdateCheckResult, UpdateProgress } from "../types/vani";

interface Props {
  isRunning: boolean;
  onReplayOnboarding: () => void;
  onSettingsUpdated?: (s: PrivacySettings) => void;
}

export function SettingsPage({ isRunning, onSettingsUpdated, onReplayOnboarding }: Props) {
  const [settings, setSettings] = useState<PrivacySettings | null>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [updateProg, setUpdateProg] = useState<UpdateProgress | null>(null);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmClearSessions, setConfirmClearSessions] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    window.vani.getPrivacySettings().then((res) => {
      setSettings(res.settings);
      setStorage(res.storage);
    });
    return window.vani.onUpdateProgress((p) => setUpdateProg(p));
  }, []);

  async function savePatch(patch: Partial<PrivacySettings>) {
    const updated = await window.vani.updatePrivacySettings(patch);
    setSettings(updated);
    onSettingsUpdated?.(updated);
  }

  async function handleCheckUpdates() {
    setChecking(true);
    setUpdateMsg(null);
    try {
      const r = await window.vani.checkUpdate();
      setUpdateCheck(r);
      if (r.error) setUpdateMsg(r.error);
    } finally {
      setChecking(false);
    }
  }

  async function handleDownloadAndInstall() {
    setDownloading(true);
    setUpdateMsg(null);
    try {
      await window.vani.downloadUpdate();
      const inst = await window.vani.installUpdate();
      if (inst.deferred) {
        setUpdateMsg(inst.reason || "Update ready; will install automatically after verification stops.");
      } else if (inst.manualFallbackRequired) {
        setUpdateMsg(inst.reason || `Downloaded to ${inst.filePath}. Run manually after closing VaniVerify.`);
      }
    } catch (err: unknown) {
      setUpdateMsg(err instanceof Error ? err.message : "Update failed");
    } finally {
      setDownloading(false);
    }
  }

  async function runClear(action: "logs" | "temp" | "sessions" | "prefs") {
    if (action === "logs") {
      const r = await window.vani.clearLogs();
      setStatusNotice(`Cleared ${r.removed} log file(s).`);
    } else if (action === "temp") {
      const r = await window.vani.clearTempAudio();
      setStatusNotice(`Cleared ${r.removed} temporary audio cache file(s).`);
    } else if (action === "sessions") {
      await window.vani.clearSessions(true);
      setConfirmClearSessions(false);
      setStatusNotice("Website session cookies and storage cleared.");
    } else if (action === "prefs") {
      const next = await window.vani.resetPreferences();
      setSettings(next);
      onSettingsUpdated?.(next);
      setStatusNotice("Saved preferences and session history reset to defaults.");
    }
  }

  return (
    <div className="flex-1 overflow-y-auto space-y-3 pr-1">
      {/* Preferences */}
      {settings && (
        <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold text-white">Verification Preferences</h2><button disabled={isRunning} onClick={onReplayOnboarding} className="rounded-lg border border-teal-800 px-3 py-1.5 text-xs text-teal-300 disabled:opacity-50">Replay Onboarding</button></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex items-center justify-between rounded-xl bg-[#060b0f] border border-slate-800 px-3 py-2.5">
              <span>Check for GitHub updates on startup</span>
              <input
                type="checkbox"
                checked={settings.autoCheckUpdates}
                onChange={(e) => savePatch({ autoCheckUpdates: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-[#060b0f] border border-slate-800 px-3 py-2.5">
              <span>Automatically mark detected mismatches as No</span>
              <input
                type="checkbox"
                disabled={isRunning}
                checked={settings.autoMarkNo}
                onChange={(e) => savePatch({ autoMarkNo: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-[#060b0f] border border-slate-800 px-3 py-2.5">
              <span>Auto-submit completed Swecha batches</span>
              <input
                type="checkbox"
                disabled={isRunning}
                checked={settings.autoSubmitBatches}
                onChange={(e) => savePatch({ autoSubmitBatches: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-xl bg-[#060b0f] border border-slate-800 px-3 py-2.5">
              <span>Stop after batches (0 = unlimited)</span>
              <input aria-label="Batch limit" type="number" min={0} max={100000} disabled={isRunning} value={settings.batchLimit} onChange={e => savePatch({ batchLimit: Number(e.target.value) })} className="w-20 rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-right" />
            </label>
            <label className="flex items-center justify-between rounded-xl bg-[#060b0f] border border-slate-800 px-3 py-2.5">
              <span>Opt into detailed transcript history in RAM/CSV</span>
              <input
                type="checkbox"
                checked={settings.optInDetailedHistory}
                onChange={(e) => savePatch({ optInDetailedHistory: e.target.checked })}
              />
            </label>
          </div>
        </div>
      )}

      {/* Auto-Updater */}
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Updates (GitHub Releases)</h2>
            <p className="text-xs text-slate-400">
              Downloads directly from Nimbuuuuu/VaniVerify Releases with SHA checksum verification.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleCheckUpdates}
              disabled={checking || downloading}
              className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-teal-800/70 hover:border-emerald-500/60 text-xs font-semibold text-teal-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} /> Check for Updates
            </button>
            <button
              onClick={() => window.vani.openExternalRelease()}
              className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-slate-700 text-xs text-slate-300 flex items-center gap-1 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Releases
            </button>
          </div>
        </div>

        {updateCheck && (
          <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-3 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span>Current: v{updateCheck.currentVersion} ({updateCheck.edition})</span>
              <span className="font-mono text-emerald-300">Latest: v{updateCheck.latestVersion}</span>
            </div>
            {updateCheck.updateAvailable ? (
              <>
                {updateCheck.releaseNotes && (
                  <pre className="whitespace-pre-wrap text-[11px] text-slate-400 max-h-28 overflow-y-auto border-t border-slate-800 pt-2">
                    {updateCheck.releaseNotes}
                  </pre>
                )}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={handleDownloadAndInstall}
                    disabled={downloading}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" /> {downloading ? "Downloading..." : "Download & Install"}
                  </button>
                  {downloading && (
                    <button
                      onClick={() => window.vani.cancelUpdateDownload()}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/30 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="text-slate-400">
                {updateCheck.offline ? "Offline or unable to reach GitHub Releases." : "You are running the latest release."}
              </div>
            )}
          </div>
        )}

        {updateProg && downloading && (
          <div className="space-y-1">
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-400" style={{ width: `${updateProg.pct}%` }} />
            </div>
            <div className="text-[11px] font-mono text-teal-300">{updateProg.stage} ({updateProg.pct}%)</div>
          </div>
        )}

        {updateMsg && (
          <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
            {updateMsg}
          </div>
        )}
      </div>

      {/* Privacy & Transparency */}
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          <h2 className="text-sm font-bold text-white">Privacy & Local Data Transparency</h2>
        </div>

        <div className="text-xs text-slate-300 space-y-1.5 leading-relaxed">
          <p>• <strong>100% Local AI Inference:</strong> All audio decoding, DSP, VAD, and Whisper Telugu transcription stay strictly on your PC.</p>
          <p>• <strong>Zero Telemetry or Accounts:</strong> No VaniVerify account, no hardware fingerprinting, no analytics, and no collection of Swecha passwords or cookies.</p>
          <p>• <strong>Website Authentication:</strong> Swecha login stays inside Electron&apos;s isolated <code className="text-teal-300">persist:swecha</code> browser session.</p>
        </div>

        {storage && (
          <div className="space-y-2 text-[11px]">
            <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-2.5 font-mono text-slate-400 space-y-0.5 break-all">
              <div>Settings: {storage.settingsPath}</div>
              <div>Logs: {storage.logsDir}</div>
              <div>Models: {storage.modelsDir}</div>
            </div>
            <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-2.5 space-y-1">
              <div className="text-slate-400 font-semibold">Documented Network Destinations:</div>
              {storage.networkDestinations.map((d) => (
                <div key={d.host} className="text-slate-300">
                  <span className="text-teal-300 font-mono">{d.host}</span> — {d.purpose}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <button
            onClick={() => runClear("logs")}
            className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-slate-700 hover:border-slate-500 text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear App Logs
          </button>
          <button
            onClick={() => runClear("temp")}
            className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-slate-700 hover:border-slate-500 text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear Temp Audio
          </button>
          <button
            onClick={() => setConfirmClearSessions(true)}
            className="px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/35 hover:bg-amber-500/25 text-amber-200 flex items-center gap-1 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Clear Website Sessions
          </button>
          <button
            onClick={() => runClear("prefs")}
            className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 hover:bg-rose-500/25 text-rose-200 flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Reset Preferences
          </button>
        </div>

        {confirmClearSessions && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-amber-200">
              Confirm clearing your stored Swecha login cookies and website session? You will need to sign in again.
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => runClear("sessions")}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
              >
                Confirm Clear Session
              </button>
              <button
                onClick={() => setConfirmClearSessions(false)}
                className="px-3 py-1 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {statusNotice && (
          <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3 py-2">
            {statusNotice}
          </div>
        )}
      </div>
    </div>
  );
}

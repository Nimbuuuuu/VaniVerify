import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  AudioWaveform,
  ListChecks,
  History,
  HardDrive,
  Settings,
  BookOpen,
  Info,
  Eye,
  EyeOff,
  Cpu,
  Download,
} from "lucide-react";
import { useAudioDecoder } from "./hooks/useAudioDecoder";
import { DashboardPage } from "./pages/DashboardPage";
import { WorkspacePage } from "./pages/WorkspacePage";
import { ReviewQueuePage } from "./pages/ReviewQueuePage";
import { SessionHistoryPage } from "./pages/SessionHistoryPage";
import { ModelManagerPage } from "./pages/ModelManagerPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TutorialPage } from "./pages/TutorialPage";
import { AboutPage } from "./pages/AboutPage";
import type {
  PageId,
  QualityMode,
  RunnerState,
  SourceId,
  StrictnessMode,
  UpdateCheckResult,
  VerificationMode,
} from "./types/vani";

const INITIAL_STATE: RunnerState = {
  isRunning: false,
  isPaused: false,
  sourceId: "swecha",
  sourceLabel: "Swecha Corpus",
  status: "Ready",
  modelLabel: "Whisper Telugu Base (INT8 ONNX)",
  activeProvider: "CPU",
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

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "workspace", label: "Workspace", icon: AudioWaveform },
  { id: "review", label: "Review Queue", icon: ListChecks },
  { id: "history", label: "History", icon: History },
  { id: "models", label: "Models & HW", icon: HardDrive },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "tutorial", label: "Tutorial", icon: BookOpen },
  { id: "about", label: "About", icon: Info },
];

export default function App() {
  useAudioDecoder();

  const [page, setPage] = useState<PageId>("dashboard");
  const [hwSummary, setHwSummary] = useState("Detecting hardware...");
  const [version, setVersion] = useState("3.0.0");
  const [browserOpen, setBrowserOpen] = useState(false);
  const [splitRatio, setSplitRatio] = useState(0.45);
  const [stats, setStats] = useState<RunnerState>(INITIAL_STATE);

  const [sourceId, setSourceId] = useState<SourceId>("swecha");
  const [verificationMode, setVerificationMode] = useState<VerificationMode>("verify");
  const [qualityMode, setQualityMode] = useState<QualityMode>("AUTO");
  const [strictness, setStrictness] = useState<StrictnessMode>("balanced");
  const [localCount, setLocalCount] = useState(0);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);

  useEffect(() => {
    window.vani.getAppInfo().then((info) => setVersion(info.version)).catch(() => {});
    window.vani.getHardware().then((hw) => setHwSummary(hw.summary)).catch(() => {});
    window.vani.getState().then((s) => setStats(s)).catch(() => {});
    window.vani.getLocalRecords().then((recs) => setLocalCount(recs.length)).catch(() => {});

    window.vani.getPrivacySettings().then(({ settings }) => {
      setQualityMode(settings.defaultQualityMode);
      setStrictness(settings.defaultStrictness);
      setVerificationMode(settings.defaultVerificationMode);
      if (settings.autoCheckUpdates) {
        window.vani
          .checkUpdate()
          .then((u) => {
            if (u.updateAvailable) setAvailableUpdate(u);
          })
          .catch(() => {});
      }
    }).catch(() => {});

    return window.vani.onRunnerUpdate((data) => setStats(data));
  }, []);

  async function handleToggleBrowser() {
    const res = await window.vani.toggleBrowser(!browserOpen, splitRatio);
    setBrowserOpen(res.browserVisible);
    setSplitRatio(res.splitRatio);
  }

  async function handleResizeBrowser(nextRatio: number) {
    setSplitRatio(nextRatio);
    await window.vani.resizeBrowser(nextRatio);
  }

  async function handleImportManifest() {
    const r = await window.vani.importLocalManifest();
    if (!r.canceled) setLocalCount(r.records.length);
  }

  async function handleImportAudio() {
    const r = await window.vani.importLocalAudioFiles();
    if (!r.canceled) setLocalCount(r.records.length);
  }

  async function handleResolveReview(recordId: string, decision: "yes" | "skip" | "dismiss", skipReason?: string) {
    await window.vani.resolveReviewItem({ recordId, decision, skipReason });
  }

  return (
    <div className="h-screen flex flex-col bg-[#060b0f] text-slate-100 select-none overflow-hidden">
      {/* Top Drag Bar */}
      <header
        className="h-12 shrink-0 border-b border-teal-950/70 bg-[#081116] px-4 flex items-center justify-between pr-36"
        style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="./logo.png" alt="VaniVerify" className="h-7 w-7 rounded-lg shrink-0" />
          <span className="font-bold tracking-tight text-white">VaniVerify</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold shrink-0">
            v{version} FOSS
          </span>
          {availableUpdate && (
            <button
              onClick={() => setPage("settings")}
              style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
              className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/40 flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Download className="w-3 h-3" /> v{availableUpdate.latestVersion} available
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
          <Cpu className="w-3.5 h-3.5 text-teal-400 shrink-0" />
          <span className="truncate max-w-[300px]" title={hwSummary}>{hwSummary}</span>
        </div>
      </header>

      {/* Main Content Area (constrained horizontally when embedded Swecha browser is open) */}
      <div
        className="flex-1 flex overflow-hidden"
        style={{ width: browserOpen ? `${Math.round(splitRatio * 100)}%` : "100%" }}
      >
        {!browserOpen && (
          <aside className="w-48 shrink-0 border-r border-teal-950/60 bg-[#081116] p-2.5 flex flex-col justify-between overflow-y-auto">
            <nav className="space-y-1">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setPage(id)}
                  className={`w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                    page === id
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                      : "text-slate-400 hover:text-white hover:bg-slate-800/40"
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </span>
                  {id === "review" && stats.reviews > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-mono">
                      {stats.reviews}
                    </span>
                  )}
                </button>
              ))}

              <button
                onClick={handleToggleBrowser}
                className="w-full mt-2 px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 text-teal-300 bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/25 transition cursor-pointer"
              >
                <Eye className="w-4 h-4 shrink-0" /> Show Browser
              </button>
            </nav>

            <div className="rounded-xl border border-teal-950/70 bg-[#060b0f] p-2.5 text-[11px] space-y-0.5">
              <div className="text-slate-500 uppercase tracking-wider font-semibold text-[10px]">Local Engine</div>
              <div className="text-teal-300 font-mono truncate">whisper-telugu-base</div>
              <div className="text-slate-500 font-mono">Provider: {stats.activeProvider}</div>
            </div>
          </aside>
        )}

        <main className="flex-1 flex flex-col overflow-hidden p-3.5 gap-3 min-w-0">
          {browserOpen && (
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap gap-1">
                {NAV_ITEMS.map(({ id, label }) => (
                  <button
                    key={id}
                    onClick={() => setPage(id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      page === id
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                        : "bg-[#0b141a] text-slate-400 hover:text-white"
                    }`}
                  >
                    {label}{id === "review" && stats.reviews > 0 ? ` (${stats.reviews})` : ""}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span>Split</span>
                  <input
                    aria-label="Resize Browser Split"
                    type="range"
                    min={34}
                    max={66}
                    value={Math.round(splitRatio * 100)}
                    onChange={(e) => handleResizeBrowser(Number(e.target.value) / 100)}
                    className="w-16 accent-emerald-400"
                  />
                </label>
                <button
                  onClick={handleToggleBrowser}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#0b141a] border border-amber-500/40 text-amber-300 flex items-center gap-1 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" /> Hide Browser
                </button>
              </div>
            </div>
          )}

          {page === "dashboard" && (
            <DashboardPage
              stats={stats}
              sourceId={sourceId}
              setSourceId={setSourceId}
              verificationMode={verificationMode}
              setVerificationMode={setVerificationMode}
              qualityMode={qualityMode}
              setQualityMode={setQualityMode}
              strictness={strictness}
              setStrictness={setStrictness}
              localCount={localCount}
              onImportManifest={handleImportManifest}
              onImportAudio={handleImportAudio}
              onOpenReview={() => setPage("review")}
            />
          )}
          {page === "workspace" && (
            <WorkspacePage
              item={stats.currentInspection}
              onResolve={
                stats.currentInspection &&
                stats.reviewQueue.some((r) => r.recordId === stats.currentInspection?.recordId)
                  ? (d, sr) => handleResolveReview(stats.currentInspection!.recordId, d, sr)
                  : undefined
              }
            />
          )}
          {page === "review" && (
            <ReviewQueuePage queue={stats.reviewQueue} onResolved={handleResolveReview} />
          )}
          {page === "history" && (
            <SessionHistoryPage history={stats.sessionHistory} perf={stats.perf} />
          )}
          {page === "models" && <ModelManagerPage />}
          {page === "settings" && (
            <SettingsPage
              isRunning={stats.isRunning}
              onSettingsUpdated={(s) => {
                setQualityMode(s.defaultQualityMode);
                setStrictness(s.defaultStrictness);
                setVerificationMode(s.defaultVerificationMode);
              }}
            />
          )}
          {page === "tutorial" && <TutorialPage />}
          {page === "about" && <AboutPage />}
        </main>
      </div>
    </div>
  );
}

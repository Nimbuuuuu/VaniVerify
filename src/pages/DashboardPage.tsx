import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Terminal,
  Activity,
  CheckCircle2,
  AlertTriangle,
  SkipForward,
  Layers,
  Cpu,
  FolderOpen,
} from "lucide-react";
import type {
  RunnerState,
  SourceId,
  StrictnessMode,
  VerificationMode,
} from "../types/vani";

interface Props {
  stats: RunnerState;
  sourceId: SourceId;
  setSourceId: (s: SourceId) => void;
  verificationMode: VerificationMode;
  setVerificationMode: (m: VerificationMode) => void;
  strictness: StrictnessMode;
  setStrictness: (s: StrictnessMode) => void;
  localCount: number;
  onImportManifest: () => void;
  onImportAudio: () => void;
}

function logColor(line: string): string {
  if (line.includes("Error:") || line.includes("FAILURE_PROTECTION")) return "text-rose-400";
  if (line.includes(": Yes")) return "text-emerald-400";
  if (line.includes(": No") || line.includes("unresolved")) return "text-amber-300";
  if (line.includes(": Skipped")) return "text-sky-300";
  if (line.includes("Batch #")) return "text-teal-300";
  return "text-slate-300";
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}

export function DashboardPage({
  stats,
  sourceId,
  setSourceId,
  verificationMode,
  setVerificationMode,
  strictness,
  setStrictness,
  localCount,
  onImportManifest,
  onImportAudio,
}: Props) {
  const logEndRef = useRef<HTMLDivElement>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [stats.logs]);

  useEffect(() => {
    if (!stats.startedAt || !stats.isRunning) return;
    const id = setInterval(() => {
      setElapsedSec(Math.max(0, Math.round((Date.now() - (stats.startedAt || Date.now())) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [stats.startedAt, stats.isRunning]);

  const totalSkip = stats.noisy + stats.silent + stats.music + stats.other;
  const sessionSec = stats.startedAt ? elapsedSec || stats.perf?.sessionDurationSec || 0 : 0;

  return (
    <div className="flex-1 flex flex-col gap-3 overflow-y-auto pr-0.5">
      {/* Controls */}
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              stats.isPaused ? "bg-amber-400" : stats.isRunning ? "bg-emerald-400 animate-pulse" : "bg-slate-600"
            }`}
          />

          <select
            aria-label="Verification Source"
            value={sourceId}
            disabled={stats.isRunning}
            onChange={(e) => setSourceId(e.target.value as SourceId)}
            className="rounded-xl bg-[#060b0f] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200 disabled:opacity-50"
          >
            <option value="swecha">Source: Swecha Corpus</option>
            <option value="local-files">Source: Local Audio ({localCount})</option>
          </select>

          <select
            aria-label="Verification Mode"
            value={sourceId === "local-files" || verificationMode === "verify" ? "accuracy" : "fast"}
            disabled={stats.isRunning}
            onChange={(e) => {
              const mode = e.target.value;
              setVerificationMode(mode === "fast" ? "fast-verify" : "verify");
            }}
            title="Fast: unverified Yes automation; Accuracy: local AI verification"
            className="rounded-xl bg-[#060b0f] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200 disabled:opacity-50"
          >
            <option value="fast" disabled={sourceId === "local-files"}>Fast Verify</option>
            <option value="accuracy">Accuracy Verify</option>
          </select>

          <select
            aria-label="Match Strictness"
            value={strictness}
            disabled={stats.isRunning || verificationMode === "fast-verify"}
            onChange={(e) => setStrictness(e.target.value as StrictnessMode)}
            className="rounded-xl bg-[#060b0f] border border-slate-800 px-2.5 py-1.5 text-xs text-slate-200 disabled:opacity-50"
          >
            <option value="lenient">Lenient</option>
            <option value="balanced">Balanced</option>
            <option value="strict">Strict</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sourceId === "local-files" && !stats.isRunning && (
            <>
              <button
                onClick={onImportManifest}
                className="px-3 py-2 rounded-xl bg-[#060b0f] border border-teal-800/70 hover:border-emerald-500/60 text-xs font-semibold text-teal-300 flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" /> CSV/JSON
              </button>
              <button
                onClick={onImportAudio}
                className="px-3 py-2 rounded-xl bg-[#060b0f] border border-slate-700 hover:border-teal-500/60 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Audio Files
              </button>
            </>
          )}

          {!stats.isRunning ? (
            <button
              onClick={() =>
                window.vani.startRunner({
                  sourceId,
                  verificationMode,
                  qualityMode: "ACCURACY",
                  strictness,
                })
              }
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-xs font-bold text-slate-950 flex items-center gap-1.5 shadow-md shadow-emerald-500/15 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Start
            </button>
          ) : (
            <>
              <button
                onClick={() => (stats.isPaused ? window.vani.resumeRunner() : window.vani.pauseRunner())}
                className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-bold text-amber-300 flex items-center gap-1.5 cursor-pointer"
              >
                {stats.isPaused ? <RotateCcw className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {stats.isPaused ? "Resume" : "Pause"}
              </button>
              <button
                onClick={() => window.vani.stopRunner()}
                className="px-3.5 py-2 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" /> Stop
              </button>
            </>
          )}
        </div>
      </div>

      {sourceId === "swecha" && verificationMode === "fast-verify" && <div className="text-xs text-amber-300 bg-amber-500/10 rounded-lg px-3 py-2">Fast Verify marks Yes without checking audio. Use only for records already validated or when unverified approval is authorized.</div>}

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <div className="rounded-xl border border-teal-950/60 bg-[#0b141a] p-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Status</span>
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-sm font-bold text-emerald-300 truncate mt-1" title={stats.status}>{stats.status}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate">{stats.sourceLabel} · Rec {stats.record}</div>
        </div>

        <div className="rounded-xl border border-teal-950/60 bg-[#0b141a] p-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>{stats.verificationMode === "fast-verify" ? "Marked Yes (unverified)" : "Verified Matches"}</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-xl font-bold text-white mt-1">{stats.yes}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Processed: {stats.processed}</div>
        </div>

        <div className="rounded-xl border border-teal-950/60 bg-[#0b141a] p-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400"><span>Marked No</span><AlertTriangle className="w-3.5 h-3.5 text-amber-400" /></div>
          <div className="text-xl font-bold text-amber-300 mt-1">{stats.noCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Unresolved: {stats.unresolvedCount} · Failed: {stats.failed}</div>
        </div>

        <div className="rounded-xl border border-teal-950/60 bg-[#0b141a] p-3">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Skips & Batches</span>
            <SkipForward className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="text-xl font-bold text-sky-300 mt-1">{totalSkip} / {stats.batches}{stats.batchLimit > 0 ? ` of ${stats.batchLimit}` : ""}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">N:{stats.noisy} S:{stats.silent} M:{stats.music} O:{stats.other}</div>
        </div>
      </div>

      {/* Telemetry & Engine Strip */}
      <div className="rounded-xl border border-teal-950/60 bg-[#0b141a] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <Cpu className="w-3.5 h-3.5 text-teal-400 shrink-0" />
          <span className="truncate">{stats.modelLabel}</span>
          <span className="px-2 py-0.5 rounded-md bg-teal-500/15 text-teal-300 border border-teal-500/30 font-mono text-[11px]">
            {stats.activeProvider}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 font-mono">
          <span>Avg: {stats.verificationMode === "fast-verify" ? Math.round(stats.fastTotalMs / Math.max(1, stats.fastApproved)) : stats.perf?.avgTotalMs ?? 0}ms</span>
          <span>Speed: {stats.verificationMode === "fast-verify" ? Math.round(stats.processed * 60 / Math.max(1, sessionSec)) : stats.perf?.recordsPerMin ?? 0} rec/min</span>
          <span>Time: {formatDuration(sessionSec)}</span>
        </div>
      </div>

      {/* Live Comparison Preview */}
      <div className="rounded-xl border border-teal-950/60 bg-[#0b141a] px-3.5 py-2.5 text-xs space-y-1.5">
        <div className="flex gap-2">
          <span className="text-slate-500 w-16 shrink-0">Expected:</span>
          <span className="text-slate-100 truncate">{stats.source || "-"}</span>
        </div>
        <div className="flex gap-2">
          <span className="text-slate-500 w-16 shrink-0">Detected:</span>
          <span className="text-emerald-300 truncate">{stats.detected || "-"}</span>
        </div>
      </div>

      {/* Live Activity Log */}
      <div className="flex-1 min-h-[150px] rounded-xl border border-teal-950/60 bg-[#04080b] p-3 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between text-[11px] text-slate-500 mb-2">
          <span className="flex items-center gap-1.5">
            <Terminal className="w-3.5 h-3.5 text-teal-500" /> Live Activity Log (local only, URLs redacted)
          </span>
          <span className="flex items-center gap-1">
            <Layers className="w-3 h-3" /> {stats.logs.length} entries
          </span>
        </div>
        <div className="flex-1 overflow-y-auto font-mono text-xs space-y-1">
          {stats.logs.length === 0 ? (
            <div className="text-slate-600">
              Ready. Open Swecha Browser to sign in, or switch Source to Local Audio Files for offline verification.
            </div>
          ) : (
            stats.logs.map((l, idx) => (
              <div key={idx} className={logColor(l)}>
                {l}
              </div>
            ))
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  );
}

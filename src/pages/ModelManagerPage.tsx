import { useEffect, useState } from "react";
import { Cpu, HardDrive, RefreshCw, Download, CheckCircle2, AlertTriangle } from "lucide-react";
import type { HardwareProfile, ModelStatusInfo } from "../types/vani";

export function ModelManagerPage() {
  const [hw, setHw] = useState<HardwareProfile | null>(null);
  const [modelInfo, setModelInfo] = useState<ModelStatusInfo | null>(null);
  const [probing, setProbing] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; message?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const [h, m] = await Promise.all([window.vani.getHardware(), window.vani.getModelStatus()]);
    setHw(h.hw);
    setModelInfo(m);
  }

  useEffect(() => {
    refresh();
    return window.vani.onModelProgress((p) => {
      setProgress({ pct: p.pct || 0, message: p.message || p.stage });
    });
  }, []);

  async function handleRerunProbe() {
    setProbing(true);
    setError(null);
    try {
      const res = await window.vani.rerunHardware();
      setHw(res.hw);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Hardware probe failed");
    } finally {
      setProbing(false);
    }
  }

  async function handleInstallOrRepair(importZip = false) {
    setInstalling(true);
    setError(null);
    try {
      if (importZip) await window.vani.importModel(); else await window.vani.installModel();
      await refresh();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Model installation failed");
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto space-y-3 pr-1">
      {/* Model Manifest Card */}
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Local Telugu ASR Model</h2>
              <p className="text-xs text-slate-400">
                {modelInfo?.manifest.modelId || "vasista22/whisper-telugu-base"} ({modelInfo?.manifest.license || "Apache-2.0"}) ·{" "}
                {modelInfo?.manifest.sizeMb ?? 327} MB INT8 ONNX
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {modelInfo?.status.valid ? (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Verified Local Model
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Missing / Incomplete
              </span>
            )}
            <button
              onClick={() => handleInstallOrRepair()}
              disabled={installing}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {installing ? "Installing..." : modelInfo?.status.valid ? "Re-verify / Repair" : "Install Model"}
            </button>
            <button onClick={() => handleInstallOrRepair(true)} disabled={installing} className="px-3 py-1.5 rounded-xl border border-slate-700 bg-[#060b0f] text-xs text-teal-300 font-semibold disabled:opacity-50">Import Model ZIP</button>
          </div>
        </div>

        {progress && installing && (
          <div className="space-y-1">
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-400 transition-all" style={{ width: `${progress.pct}%` }} />
            </div>
            <div className="text-[11px] font-mono text-teal-300">{progress.message} ({progress.pct}%)</div>
          </div>
        )}

        {modelInfo && (
          <div className="text-[11px] font-mono text-slate-400 bg-[#060b0f] border border-slate-800/80 rounded-xl px-3 py-2 break-all">
            Path: {modelInfo.status.modelDir}
          </div>
        )}
      </div>

      {/* Hardware & Execution Provider Card */}
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-teal-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Hardware Profile & Execution Provider</h2>
              <p className="text-xs text-slate-400">
                Active Provider is only marked GPU after an isolated warmup inference succeeds.
              </p>
            </div>
          </div>
          <button
            onClick={handleRerunProbe}
            disabled={probing}
            className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-teal-800/70 hover:border-emerald-500/60 text-xs font-semibold text-teal-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${probing ? "animate-spin" : ""}`} />
            {probing ? "Probing in Isolated Process..." : "Re-run Hardware Probe"}
          </button>
        </div>

        {hw && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#060b0f] border border-slate-800/80 p-3 space-y-1">
              <div className="text-slate-500">Processor & Memory</div>
              <div className="text-slate-100 font-semibold">{hw.cpuModel}</div>
              <div className="text-slate-400 font-mono">
                {hw.logicalThreads} threads · {hw.freeRamGb} / {hw.totalRamGb} GB RAM free
              </div>
            </div>

            <div className="rounded-xl bg-[#060b0f] border border-slate-800/80 p-3 space-y-1">
              <div className="text-slate-500">Active ONNX Provider</div>
              <div className="text-emerald-300 font-mono font-bold">
                {hw.activeProvider.toUpperCase()} {hw.probeVerified ? "(Probe Verified)" : "(Safe Default)"}
              </div>
              <div className="text-slate-400 font-mono">
                Backends: {hw.supportedBackends.join(", ")} · GPU: {hw.primaryGpu ? `${hw.primaryGpu.name} (${hw.primaryGpu.dedicatedVramGb} GB)` : "None"}
              </div>
            </div>
          </div>
        )}

        {hw?.fallbackReason && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200">
            Fallback note: {hw.fallbackReason}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

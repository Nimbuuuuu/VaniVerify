import { useState } from "react";
import { Check, SkipForward, Trash2, Eye } from "lucide-react";
import { DiffHighlight } from "../components/DiffHighlight";
import { WaveformView } from "../components/WaveformView";
import type { InspectionItem } from "../types/vani";

interface Props {
  queue: InspectionItem[];
  onResolved: (recordId: string, decision: "yes" | "skip" | "dismiss", skipReason?: string) => Promise<void>;
}

export function ReviewQueuePage({ queue, onResolved }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const selected = queue.find((q) => q.recordId === selectedId) || queue[0] || null;

  async function act(recordId: string, decision: "yes" | "skip" | "dismiss", skipReason?: string) {
    setBusyId(recordId);
    try {
      await onResolved(recordId, decision, skipReason);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex-1 flex flex-col gap-3 overflow-y-auto pr-1">
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-white">Review Queue ({queue.length})</h2>
          <p className="text-xs text-slate-400">
            Mismatches, uncertain transcriptions, and critical differences are held here for human judgment—never silently skipped.
          </p>
        </div>
      </div>

      {queue.length === 0 ? (
        <div className="flex-1 rounded-2xl border border-teal-950/60 bg-[#0b141a] p-8 flex items-center justify-center text-sm text-slate-500">
          Review queue is empty.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 flex-1 overflow-hidden">
          <div className="rounded-2xl border border-teal-950/60 bg-[#0b141a] p-3 space-y-2 overflow-y-auto">
            {queue.map((item) => (
              <div
                key={item.recordId}
                onClick={() => setSelectedId(item.recordId)}
                className={`rounded-xl p-3 border text-xs cursor-pointer transition ${
                  selected?.recordId === item.recordId
                    ? "bg-emerald-500/10 border-emerald-500/40"
                    : "bg-[#060b0f] border-slate-800/80 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-bold text-white">Record #{item.idx + 1}</span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono text-[10px]">
                    {item.outcome}
                  </span>
                </div>
                <div className="text-slate-300 truncate">{item.expected}</div>
                <div className="text-slate-500 text-[11px] truncate mt-0.5">{item.reason}</div>
              </div>
            ))}
          </div>

          {selected && (
            <div className="rounded-2xl border border-teal-950/60 bg-[#0b141a] p-4 space-y-3 overflow-y-auto">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-teal-400" /> Record #{selected.idx + 1}
                </span>
                <span className="text-xs font-mono text-amber-300">
                  Score {Math.round((selected.matchScore || 0) * 100)}%
                </span>
              </div>

              <WaveformView waveform={selected.waveform || []} audioSrc={selected.audioSrc} />
              <DiffHighlight comparison={selected.comparison} expected={selected.expected} detected={selected.detected} />

              <div className="text-xs text-slate-400 bg-[#060b0f] p-2.5 rounded-xl border border-slate-800/80">
                {selected.reason}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  disabled={busyId === selected.recordId}
                  onClick={() => act(selected.recordId, "yes")}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" /> Approve (Yes)
                </button>
                <button
                  disabled={busyId === selected.recordId}
                  onClick={() => act(selected.recordId, "skip", "noisy")}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" /> Noisy
                </button>
                <button
                  disabled={busyId === selected.recordId}
                  onClick={() => act(selected.recordId, "skip", "silent")}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Silent
                </button>
                <button
                  disabled={busyId === selected.recordId}
                  onClick={() => act(selected.recordId, "dismiss")}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Dismiss
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

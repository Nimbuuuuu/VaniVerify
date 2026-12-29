import { Download } from "lucide-react";
import type { HistoryEntry, PerfSummary } from "../types/vani";

interface Props {
  history: HistoryEntry[];
  perf: PerfSummary | null;
}

export function SessionHistoryPage({ history, perf }: Props) {
  return (
    <div className="flex-1 flex flex-col gap-3 overflow-y-auto pr-1">
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-white">Session History & Performance Telemetry</h2>
          <p className="text-xs text-slate-400">
            Transcript text is excluded from history by default unless enabled in Privacy Settings.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => window.vani.exportResults("csv", history)}
            className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-teal-800/70 hover:border-emerald-500/60 text-xs font-semibold text-teal-300 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            onClick={() => window.vani.exportResults("json", history)}
            className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-slate-700 hover:border-teal-500/60 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </button>
        </div>
      </div>

      {perf && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
          <div className="rounded-xl bg-[#0b141a] border border-teal-950/60 p-3">
            <div className="text-[10px] text-slate-500">Median / P95 Latency</div>
            <div className="text-sm text-emerald-300 font-bold mt-1">{perf.medianMs}ms / {perf.p95Ms}ms</div>
          </div>
          <div className="rounded-xl bg-[#0b141a] border border-teal-950/60 p-3">
            <div className="text-[10px] text-slate-500">Fetch / Decode / DSP</div>
            <div className="text-sm text-slate-200 mt-1">{perf.avgFetchMs} / {perf.avgDecodeMs} / {perf.avgDspMs}ms</div>
          </div>
          <div className="rounded-xl bg-[#0b141a] border border-teal-950/60 p-3">
            <div className="text-[10px] text-slate-500">Real-Time Factor (RTF)</div>
            <div className="text-sm text-sky-300 font-bold mt-1">{perf.rtf}x ({perf.recordsPerMin} rec/min)</div>
          </div>
          <div className="rounded-xl bg-[#0b141a] border border-teal-950/60 p-3">
            <div className="text-[10px] text-slate-500">Worker RSS / Peak</div>
            <div className="text-sm text-slate-200 mt-1">{perf.rssMb} / {perf.peakRssMb} MB</div>
          </div>
        </div>
      )}

      <div className="flex-1 rounded-2xl border border-teal-950/60 bg-[#0b141a] overflow-hidden flex flex-col">
        <div className="overflow-auto flex-1">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#060b0f] text-slate-400 border-b border-teal-950/60 sticky top-0">
              <tr>
                <th className="px-3 py-2.5">Time</th>
                <th className="px-3 py-2.5">Outcome</th>
                <th className="px-3 py-2.5">Score</th>
                <th className="px-3 py-2.5">WER / CER</th>
                <th className="px-3 py-2.5">Latency</th>
                <th className="px-3 py-2.5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No records processed in this session yet.
                  </td>
                </tr>
              ) : (
                history.map((h, i) => (
                  <tr key={`${h.id}-${i}`} className="hover:bg-slate-800/30">
                    <td className="px-3 py-2 font-mono text-slate-400">{h.ts.slice(11, 19)}</td>
                    <td className="px-3 py-2 font-semibold text-emerald-300">{h.outcome}</td>
                    <td className="px-3 py-2 font-mono">{h.matchScore == null ? "—" : `${Math.round(h.matchScore * 100)}%`}</td>
                    <td className="px-3 py-2 font-mono text-slate-300">
                      {h.wordErrorRate ?? "-"} / {h.charErrorRate ?? "-"}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-400">{h.totalMs}ms</td>
                    <td className="px-3 py-2 text-slate-300 truncate max-w-[260px]" title={h.reason}>
                      {h.reason}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

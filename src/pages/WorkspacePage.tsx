import { WaveformView } from "../components/WaveformView";
import { DiffHighlight } from "../components/DiffHighlight";
import type { InspectionItem } from "../types/vani";

interface Props {
  item: InspectionItem | null;
  onResolve?: (decision: "yes" | "skip", skipReason?: string) => void;
}

export function WorkspacePage({ item, onResolve }: Props) {
  if (!item) {
    return (
      <div className="flex-1 rounded-2xl border border-teal-950/60 bg-[#0b141a] p-8 flex items-center justify-center text-sm text-slate-400">
        No recording has been inspected yet in this session. Run verification or select an item from the Review Queue.
      </div>
    );
  }

  const vad = item.vad;
  const cmp = item.comparison;

  return (
    <div className="flex-1 overflow-y-auto space-y-3 pr-1">
      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Verification Workspace — Record #{item.idx + 1}</h2>
            <p className="text-xs text-slate-400">{item.reason}</p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
              {item.outcome}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#060b0f] border border-slate-800 text-slate-200 font-mono">
              Score {Math.round((item.matchScore || 0) * 100)}%
            </span>
          </div>
        </div>

        <WaveformView waveform={item.waveform || []} audioSrc={item.audioSrc} />
      </div>

      <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl bg-[#060b0f] border border-slate-800/80 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1">Expected Sentence</div>
            <div className="text-slate-100 leading-relaxed">{item.expected || "-"}</div>
          </div>
          <div className="rounded-xl bg-[#060b0f] border border-slate-800/80 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 mb-1">
              Detected Transcript (Pass {item.passUsed})
            </div>
            <div className="text-emerald-300 leading-relaxed">{item.detected || "(empty)"}</div>
          </div>
        </div>

        <DiffHighlight comparison={cmp} expected={item.expected} detected={item.detected} />

        {cmp && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs font-mono">
            <div className="rounded-lg bg-[#060b0f] px-3 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">WER</div>
              <div className="text-slate-100">{cmp.wordErrorRate}</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-3 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">CER</div>
              <div className="text-slate-100">{cmp.charErrorRate}</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-3 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">Grapheme Sim</div>
              <div className="text-slate-100">{cmp.graphemeSimilarity}</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-3 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">Phonetic Sim</div>
              <div className="text-slate-100">{cmp.phoneticSimilarity}</div>
            </div>
          </div>
        )}
      </div>

      {vad && (
        <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 space-y-2">
          <div className="text-xs font-bold text-slate-200">DSP & Voice Activity Diagnostics</div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
            <div className="rounded-lg bg-[#060b0f] px-2.5 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">VAD Class</div>
              <div className="text-teal-300 truncate">{vad.category}</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-2.5 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">Duration</div>
              <div>{vad.durationSec}s</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-2.5 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">RMS / Peak</div>
              <div>{vad.rmsDbfs} / {vad.peakDbfs}</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-2.5 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">SNR</div>
              <div>{vad.snrDb} dB</div>
            </div>
            <div className="rounded-lg bg-[#060b0f] px-2.5 py-2 border border-slate-800/70">
              <div className="text-[10px] text-slate-500">Flatness / ZCR</div>
              <div>{vad.spectralFlatness} / {vad.zcr}</div>
            </div>
          </div>
        </div>
      )}

      {onResolve && (
        <div className="rounded-2xl border border-teal-950/70 bg-[#0b141a] p-4 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-300">Manual Review Controls:</span>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onResolve("yes")}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold cursor-pointer"
            >
              Approve (Yes)
            </button>
            <button
              onClick={() => onResolve("skip", "noisy")}
              className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold cursor-pointer"
            >
              Skip: Noisy
            </button>
            <button
              onClick={() => onResolve("skip", "silent")}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
            >
              Skip: Silent
            </button>
            <button
              onClick={() => onResolve("skip", "music")}
              className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 text-xs font-semibold cursor-pointer"
            >
              Skip: Music
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import type { ComparisonResult } from "../types/vani";

interface Props {
  comparison: ComparisonResult | null;
  expected: string;
  detected: string;
}

export function DiffHighlight({ comparison, expected, detected }: Props) {
  if (!comparison) {
    return (
      <div className="space-y-2 text-xs">
        <div>
          <span className="text-slate-400 font-semibold">Expected:</span>{" "}
          <span className="text-slate-100">{expected || "-"}</span>
        </div>
        <div>
          <span className="text-slate-400 font-semibold">Detected:</span>{" "}
          <span className="text-emerald-300">{detected || "-"}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap gap-1.5 items-center">
        <span className="text-slate-400 font-semibold mr-1">Word Alignment:</span>
        {comparison.alignment.map((op, i) => {
          if (op.op === "equal") {
            return (
              <span key={i} className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-200 border border-emerald-500/25">
                {op.expected}
              </span>
            );
          }
          if (op.op === "delete") {
            return (
              <span key={i} className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/35 line-through" title="Missing in audio">
                −{op.expected}
              </span>
            );
          }
          if (op.op === "insert") {
            return (
              <span key={i} className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/35" title="Extra in audio">
                +{op.detected}
              </span>
            );
          }
          return (
            <span key={i} className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-200 border border-amber-500/35" title="Word substitution">
              {op.expected} → {op.detected}
            </span>
          );
        })}
      </div>

      {comparison.criticalDifferences.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {comparison.criticalDifferences.map((cd, i) => (
            <span key={i} className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono text-[11px]">
              {String(cd.type || "CRITICAL_DIFF")}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

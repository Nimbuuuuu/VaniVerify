export function TutorialPage() {
  return (
    <div className="flex-1 rounded-2xl border border-teal-950/60 bg-[#0b141a] p-5 space-y-4 overflow-y-auto text-xs text-slate-300 leading-relaxed">
      <h2 className="text-base font-bold text-white">VaniVerify Quick Start Guide</h2>

      <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-4 space-y-2">
        <h3 className="text-sm font-bold text-emerald-400">Mode A: Swecha Corpus Proofreading</h3>
        <p>1. Click <strong>Show Browser</strong> in the top bar or sidebar and sign into your official Swecha Corpus account.</p>
        <p>2. Select <strong>Two-Pass Verify</strong> (recommended) or <strong>Fast Verify</strong> (single-pass ASR + critical safeguards), plus your strictness level.</p>
        <p>3. Click <strong>Start</strong>. Mismatches, missing/repeated words, or uncertain transcriptions are sent to the <strong>Review Queue</strong> so dataset accuracy stays clean.</p>
        <p>4. Use <strong>Pause</strong>, <strong>Resume</strong>, or <strong>Stop</strong> anytime.</p>
      </div>

      <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-4 space-y-2">
        <h3 className="text-sm font-bold text-teal-300">Mode B: Offline Local Audio Files (No Account Required)</h3>
        <p>1. Switch the Dashboard source dropdown to <strong>Source: Local Audio</strong>.</p>
        <p>2. Click <strong>CSV/JSON</strong> to load a transcript manifest (e.g. <code>audio,text</code> columns) or pick standalone audio files.</p>
        <p>3. Click <strong>Start</strong> to verify offline, inspect waveforms and diffs in <strong>Workspace</strong>, and export results as CSV or JSON from <strong>History</strong>.</p>
      </div>

      <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-4 space-y-2">
        <h3 className="text-sm font-bold text-amber-300">Critical Verification Safeguards</h3>
        <p>Even in Lenient mode, VaniVerify blocks auto-approval if a recording has missing words, extra repeated words, numeric/decimal mismatches, date/time shifts, or negation changes.</p>
      </div>
    </div>
  );
}

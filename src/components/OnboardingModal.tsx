import { useState } from "react";
import { ChevronLeft, ChevronRight, X, Sparkles } from "lucide-react";

interface Props {
  open: boolean;
  onFinish: () => void;
}

const STEPS = [
  { title: "Welcome to VaniVerify", body: "Verify Telugu recordings locally. The application is free and open source, with no VaniVerify account or premium key.", tip: "Your recordings stay on your computer during AI processing." },
  {
    title: "Swecha Login & Embedded Browser",
    tip: "Your login stays isolated in Electron's persist:swecha session partition. VaniVerify never reads your password.",
    body: "Click Show Browser in the left sidebar or top bar to open corpus.swecha.org directly inside VaniVerify. Sign in once, then click Hide Browser anytime to let verification run in the background.",
  },
  {
    title: "Offline Local Audio Verification",
    tip: "Works 100% offline with zero internet or website account.",
    body: "Switch Source to Local Audio Files on the Dashboard to load CSV/JSON transcript manifests alongside .wav, .mp3, .ogg, or .flac clips for local verification and export.",
  },
  {
    title: "Fast & Accuracy Verify",
    tip: "Fast Verify never starts the local AI, downloads audio, or checks the recording. It is Swecha-only.",
    body: "Fast Verify is the default and marks Yes without checking audio. Choose Accuracy Verify to use the local AI model and validate recordings.",
  },
  {
    title: "Automatic Yes, No & Skip Decisions",
    tip: "Accuracy Verify uses Other for speech that does not match or cannot be verified. Technical failures retry.",
    body: "Accuracy Verify marks matches Yes, mismatches No → Skip → Other, and confirmed silence, noise or music with their respective reason.",
  },
  {
    title: "Dashboard Statistics & Controls",
    tip: "Auto-submit and continuous batches are enabled by default. Set a batch limit in Settings (0 = unlimited).",
    body: "Monitor Yes, No, Skips & Batches, active mode, and records/minute in real time. Use Pause, Resume, or Stop anytime.",
  },
  {
    title: "Workspace, Waveform & Word Diffs",
    tip: "Inspect missing (−), extra (+), and substituted (→) Telugu words at a glance.",
    body: "Open Workspace to play the current clip, inspect its real PCM waveform, check WER/CER scores, and review DSP/VAD signal metrics (RMS, Peak, SNR, Flatness, ZCR).",
  },
  {
    title: "Model Manager & Hardware",
    tip: "GPU acceleration is only shown after an isolated warmup inference passes.",
    body: "Visit Models & HW to verify the bundled INT8 Telugu Whisper ONNX model, view CPU/GPU/RAM info, or run an isolated execution provider probe.",
  },
  {
    title: "History, Exports, Privacy & Updates",
    tip: "Transcript text is excluded from history by default unless enabled in Settings.",
    body: "Export session results to CSV or JSON in History. Manage local logs, temporary caches, website sessions, GitHub Releases updates, or replay this tutorial anytime inside Settings.",
  },
  { title: "Ready to verify", body: "Choose your source, select a mode and click Start. You can replay this guide anytime in Settings or Tutorial.", tip: "Check your first few results to confirm the selected mode works with your recordings." },
];

export function OnboardingModal({ open, onFinish }: Props) {
  const [stepIdx, setStepIdx] = useState(0);
  if (!open) return null;

  const step = STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === STEPS.length - 1;
  const pct = Math.round(((stepIdx + 1) / STEPS.length) * 100);

  return (
    <div
      role="dialog"
      aria-label="VaniVerify Interactive Onboarding"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-teal-800/70 bg-[#0b141a] p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <img src="./logo.png" alt="VaniVerify" className="h-8 w-8 rounded-lg" />
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" /> Welcome to VaniVerify v3.1
              </h2>
              <p className="text-[11px] text-teal-300 font-mono">
                Step {stepIdx + 1} of {STEPS.length} ({pct}%)
              </p>
            </div>
          </div>
          <button
            onClick={onFinish}
            aria-label="Skip Tutorial"
            className="px-2.5 py-1 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-800/60 flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> Skip
          </button>
        </div>

        <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all" style={{ width: `${pct}%` }} />
        </div>

        <div className="rounded-xl bg-[#060b0f] border border-slate-800/80 p-4 space-y-2.5">
          <h3 className="text-base font-bold text-emerald-300">{step.title}</h3>
          <p className="text-xs text-slate-200 leading-relaxed">{step.body}</p>
          <div className="rounded-lg bg-teal-500/10 border border-teal-500/25 px-3 py-2 text-[11px] text-teal-200">
            <strong>Tip:</strong> {step.tip}
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            disabled={isFirst}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="px-3 py-1.5 rounded-xl bg-[#060b0f] border border-slate-700 disabled:opacity-40 text-xs font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Back
          </button>

          {isLast ? (
            <button
              onClick={onFinish}
              className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-xs font-bold text-slate-950 cursor-pointer"
            >
              Start Using VaniVerify
            </button>
          ) : (
            <button
              onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))}
              className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 flex items-center gap-1 cursor-pointer"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

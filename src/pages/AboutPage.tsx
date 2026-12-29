import { useEffect, useState } from "react";
import { ShieldCheck, Code2 } from "lucide-react";

export function AboutPage() {
  const [info, setInfo] = useState<{ name: string; version: string; edition: string; license: string; repository: string } | null>(null);

  useEffect(() => {
    window.vani.getAppInfo().then(setInfo).catch(() => {});
  }, []);

  return (
    <div className="flex-1 rounded-2xl border border-teal-950/60 bg-[#0b141a] p-5 space-y-4 overflow-y-auto text-xs text-slate-300 leading-relaxed">
      <div className="flex items-center gap-3">
        <img src="./logo.png" alt="VaniVerify" className="h-12 w-12 rounded-2xl shadow-lg" />
        <div>
          <h2 className="text-lg font-bold text-white">VaniVerify v{info?.version || "3.1.0"}</h2>
          <p className="text-teal-300">Free & Open Source Edition ({info?.license || "MIT"} License)</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-3.5 space-y-1">
          <div className="text-slate-400 font-semibold flex items-center gap-1.5">
            <Code2 className="w-4 h-4 text-emerald-400" /> Distribution
          </div>
          <div>Edition: <span className="font-mono text-white">{info?.edition || "nsis"}</span></div>
          <div>Repository: <span className="font-mono text-teal-300 break-all">{info?.repository || "https://github.com/Nimbuuuuu/VaniVerify"}</span></div>
        </div>

        <div className="rounded-xl bg-[#060b0f] border border-slate-800 p-3.5 space-y-1">
          <div className="text-slate-400 font-semibold flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Core Commitments
          </div>
          <div>• 100% Free — no license keys or hardware tracking</div>
          <div>• Local ONNX Telugu transcription (`vasista22/whisper-telugu-base`, Apache-2.0)</div>
        </div>
      </div>

      <p className="text-slate-400">
        Open-source desktop assistant for accurate Telugu dataset verification and proofreading. See
        <code className="text-teal-300 mx-1">LICENSE</code> and <code className="text-teal-300 mx-1">THIRD_PARTY_NOTICES.md</code> for full attributions.
      </p>
    </div>
  );
}

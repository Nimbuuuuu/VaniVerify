import { useEffect, useRef } from "react";

interface Props {
  waveform: number[];
  audioSrc: string | null;
}

export function WaveformView({ waveform, audioSrc }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#04080b";
    ctx.fillRect(0, 0, w, h);

    if (!waveform.length) {
      ctx.fillStyle = "#334155";
      ctx.fillRect(0, h / 2 - 1, w, 2);
      return;
    }

    const barW = Math.max(2, Math.floor(w / waveform.length) - 1);
    const gap = Math.max(1, Math.floor((w - barW * waveform.length) / Math.max(1, waveform.length)));

    waveform.forEach((amp, i) => {
      const clamped = Math.max(0.04, Math.min(1, amp));
      const barH = Math.max(3, clamped * (h - 10));
      const x = i * (barW + gap);
      const y = (h - barH) / 2;
      ctx.fillStyle = clamped > 0.85 ? "#f59e0b" : "#34d399";
      ctx.fillRect(x, y, barW, barH);
    });
  }, [waveform]);

  return (
    <div className="space-y-2.5">
      <canvas
        ref={canvasRef}
        width={640}
        height={72}
        className="w-full h-[72px] rounded-xl border border-teal-950/70 bg-[#04080b]"
      />
      {audioSrc ? (
        <audio controls src={audioSrc} className="w-full h-9 rounded-lg" />
      ) : (
        <div className="text-[11px] text-slate-500">Audio preview loads once a record is inspected.</div>
      )}
    </div>
  );
}

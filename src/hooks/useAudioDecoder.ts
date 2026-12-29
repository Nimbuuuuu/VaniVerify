import { useEffect } from "react";

function downmixChannelsToMono(decoded: AudioBuffer): Float32Array {
  const numCh = decoded.numberOfChannels;
  const len = decoded.length;
  if (numCh <= 1) {
    return new Float32Array(decoded.getChannelData(0));
  }
  const out = new Float32Array(len);
  const inv = 1 / numCh;
  for (let ch = 0; ch < numCh; ch++) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      out[i] += data[i] * inv;
    }
  }
  return out;
}

function resampleTo16k(mono: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return mono;
  const ratio = sourceRate / 16000;
  const outLen = Math.max(1, Math.round(mono.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = mono[Math.min(mono.length - 1, idx)];
    const s1 = mono[Math.min(mono.length - 1, idx + 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export function useAudioDecoder() {
  useEffect(() => {
    const unsub = window.vani.onDecodeRequest(async ({ id, bytes }) => {
      const ctx = new AudioContext({ sampleRate: 16000 });
      try {
        const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const decoded = await ctx.decodeAudioData(ab);
        const mono = downmixChannelsToMono(decoded);
        const pcm16k = resampleTo16k(mono, decoded.sampleRate);
        window.vani.sendDecodedPcm(id, new Uint8Array(pcm16k.buffer));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Audio decode failed";
        window.vani.sendDecodedPcm(id, null, msg);
      } finally {
        await ctx.close().catch(() => {});
      }
    });
    return unsub;
  }, []);
}

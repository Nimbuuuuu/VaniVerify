/**
 * High-resolution local performance telemetry with accurate cumulative counters for long sessions
 * AND rolling percentile calculation (no private transcripts or URLs recorded).
 */

class PerformanceMonitor {
  constructor() {
    this.windowSamples = [];
    this.coldStartMs = null;
    this.startTime = Date.now();
    this.totalCount = 0;
    this.sumTotalMs = 0;
    this.sumAsr1Ms = 0;
    this.sumAsr2Ms = 0;
    this.sumVadMs = 0;
    this.sumDspMs = 0;
    this.sumCmpMs = 0;
    this.sumFetchMs = 0;
    this.sumDecodeMs = 0;
    this.sumAudioSec = 0;
    this.peakRssMb = 0;
  }

  record(entry) {
    if (entry.coldStart && this.coldStartMs === null && entry.initMs) {
      this.coldStartMs = entry.initMs;
    }
    const rssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    this.totalCount++;
    this.sumTotalMs += entry.totalMs || 0;
    this.sumAsr1Ms += entry.asr1Ms || 0;
    this.sumAsr2Ms += entry.asr2Ms || 0;
    this.sumVadMs += entry.vadMs || 0;
    this.sumDspMs += entry.dspMs || 0;
    this.sumCmpMs += entry.compareMs || 0;
    this.sumFetchMs += entry.fetchMs || 0;
    this.sumDecodeMs += entry.decodeMs || 0;
    this.sumAudioSec += entry.audioSec || 0;
    if (rssMb > this.peakRssMb) this.peakRssMb = rssMb;

    this.windowSamples.push({
      totalMs: entry.totalMs || 0,
      rssMb,
      ts: Date.now(),
    });
    if (this.windowSamples.length > 500) this.windowSamples.shift();
  }

  summary() {
    const rssNow = Math.round(process.memoryUsage().rss / (1024 * 1024));
    if (!this.totalCount) {
      return {
        count: 0,
        coldStartMs: this.coldStartMs,
        avgTotalMs: 0,
        medianMs: 0,
        p95Ms: 0,
        avgFetchMs: 0,
        avgDecodeMs: 0,
        avgDspMs: 0,
        avgVadMs: 0,
        avgAsr1Ms: 0,
        avgAsr2Ms: 0,
        avgCompareMs: 0,
        rtf: 0,
        recordsPerMin: 0,
        rssMb: rssNow,
        peakRssMb: this.peakRssMb || rssNow,
        sessionDurationSec: Math.round((Date.now() - this.startTime) / 1000),
      };
    }

    const totals = this.windowSamples.map((s) => s.totalMs).sort((a, b) => a - b);
    const medianMs = totals[Math.floor(totals.length / 2)];
    const p95Ms = totals[Math.min(totals.length - 1, Math.floor(totals.length * 0.95))];
    const totalAsrMs = this.sumAsr1Ms + this.sumAsr2Ms;
    const totalAudioMs = this.sumAudioSec * 1000;
    const rtf = totalAudioMs > 0 ? Number((totalAsrMs / totalAudioMs).toFixed(3)) : 0;
    const elapsedMin = Math.max(0.05, (Date.now() - this.startTime) / 60000);
    const recordsPerMin = Number((this.totalCount / elapsedMin).toFixed(1));

    return {
      count: this.totalCount,
      coldStartMs: this.coldStartMs,
      avgTotalMs: Math.round(this.sumTotalMs / this.totalCount),
      medianMs,
      p95Ms,
      avgFetchMs: Math.round(this.sumFetchMs / this.totalCount),
      avgDecodeMs: Math.round(this.sumDecodeMs / this.totalCount),
      avgDspMs: Math.round(this.sumDspMs / this.totalCount),
      avgVadMs: Math.round(this.sumVadMs / this.totalCount),
      avgAsr1Ms: Math.round(this.sumAsr1Ms / this.totalCount),
      avgAsr2Ms: Math.round(this.sumAsr2Ms / this.totalCount),
      avgCompareMs: Math.round(this.sumCmpMs / this.totalCount),
      rtf,
      recordsPerMin,
      rssMb: rssNow,
      peakRssMb: Math.max(this.peakRssMb, rssNow),
      sessionDurationSec: Math.round((Date.now() - this.startTime) / 1000),
    };
  }
}

module.exports = { PerformanceMonitor };

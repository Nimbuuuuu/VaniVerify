export type PageId =
  | "dashboard"
  | "workspace"
  | "history"
  | "models"
  | "settings"
  | "tutorial"
  | "about";

export type QualityMode = "AUTO" | "FAST" | "BALANCED" | "ACCURACY";
export type StrictnessMode = "lenient" | "balanced" | "strict";
export type VerificationMode = "verify" | "fast-verify";
export type SourceId = "swecha" | "local-files";

export interface AlignmentOp {
  op: "equal" | "substitute" | "delete" | "insert";
  expected: string | null;
  detected: string | null;
}

export interface ComparisonResult {
  exactMatch: boolean;
  controlledExactMatch: boolean;
  wordErrorRate: number;
  charErrorRate: number;
  graphemeDistance: number;
  graphemeSimilarity: number;
  phoneticSimilarity: number;
  stemSimilarity: number;
  missingWords: string[];
  extraWords: string[];
  substitutions: Array<{ expected: string; detected: string }>;
  repeatedWords: string[];
  orderDifferences: boolean;
  lengthDifference: number;
  criticalDifferences: Array<Record<string, unknown>>;
  alignment: AlignmentOp[];
}

export interface VadMetrics {
  category: string;
  durationSec: number;
  rmsDbfs: number;
  peakDbfs: number;
  noiseFloorDbfs: number;
  snrDb: number;
  speechDurationSec: number;
  speechRatio: number;
  spectralFlatness: number;
  midBandRatio: number;
  zcr: number;
  speechProbability: number;
  reason?: string | null;
}

export interface InspectionItem {
  recordId: string;
  idx: number;
  sourceId: SourceId;
  expected: string;
  detected: string;
  outcome: string;
  reason: string;
  matchScore: number;
  comparison: ComparisonResult | null;
  vad: VadMetrics | null;
  waveform: number[];
  passUsed: number;
  timings: Record<string, number>;
  audioSrc: string | null;
  status?: string;
}

export interface HistoryEntry {
  id: string;
  ts: string;
  sourceId: SourceId;
  outcome: string;
  action: string;
  matchScore: number | null;
  wordErrorRate: number | null;
  charErrorRate: number | null;
  totalMs: number;
  durationSec: number;
  reason: string;
  expected?: string;
  detected?: string;
}

export interface PerfSummary {
  count: number;
  coldStartMs: number | null;
  avgTotalMs: number;
  medianMs: number;
  p95Ms: number;
  avgFetchMs: number;
  avgDecodeMs: number;
  avgDspMs: number;
  avgVadMs: number;
  avgAsr1Ms: number;
  avgAsr2Ms: number;
  avgCompareMs: number;
  rtf: number;
  recordsPerMin: number;
  rssMb: number;
  peakRssMb: number;
  sessionDurationSec: number;
}

export interface RunnerState {
  isRunning: boolean;
  isPaused: boolean;
  sourceId: SourceId;
  sourceLabel: string;
  verificationMode: VerificationMode;
  fastApproved: number;
  fastTotalMs: number;
  batchLimit: number;
  status: string;
  modelLabel: string;
  activeProvider: string;
  record: string;
  processed: number;
  yes: number;
  noCount: number;
  unresolvedCount: number;
  noisy: number;
  silent: number;
  music: number;
  other: number;
  failed: number;
  batches: number;
  startedAt: number | null;
  source: string;
  detected: string;
  currentInspection: InspectionItem | null;
  sessionHistory: HistoryEntry[];
  perf: PerfSummary | null;
  logs: string[];
}

export interface HardwareProfile {
  cpuModel: string;
  logicalThreads: number;
  totalRamGb: number;
  freeRamGb: number;
  gpus: Array<{ name: string; vendor: string; dedicatedVramGb: number; availableVramGb: number | null; driverVersion: string | null }>;
  primaryGpu: { name: string; vendor: string; dedicatedVramGb: number } | null;
  supportedBackends: string[];
  requestedProvider: string;
  activeProvider: string;
  probeVerified: boolean;
  fallbackReason: string | null;
}

export interface PrivacySettings {
  autoCheckUpdates: boolean;
  defaultQualityMode: QualityMode;
  defaultStrictness: StrictnessMode;
  defaultVerificationMode: VerificationMode;
  maxRetries: number;
  optInDetailedHistory: boolean;
  autoSubmitBatches: boolean;
  batchLimit: number;
  autoMarkNo: boolean;
  onboardingCompleted: boolean;
}

export interface StorageInfo {
  userDataDir: string;
  settingsPath: string;
  historyPath: string;
  logsDir: string;
  tempAudioDir: string;
  modelsDir: string;
  networkDestinations: Array<{ host: string; purpose: string }>;
}

export interface UpdateCheckResult {
  updateAvailable: boolean;
  offline: boolean;
  currentVersion: string;
  latestVersion: string;
  edition: string;
  assetName?: string;
  assetSize?: number;
  hasChecksum?: boolean;
  releaseNotes: string;
  releaseUrl: string;
  error?: string;
}

export interface UpdateProgress {
  stage: "downloading" | "verifying" | "ready";
  pct: number;
  received?: number;
  total?: number;
  checksumVerified?: boolean;
  signed?: boolean;
  signatureStatus?: string;
}

export interface ModelStatusInfo {
  manifest: {
    modelId: string;
    version: string;
    license: string;
    upstreamRepo: string;
    sizeMb: number;
  };
  status: {
    installed: boolean;
    valid: boolean;
    modelDir: string;
    missingFiles: string[];
    mismatchedFiles: Array<{ file: string; reason: string }>;
  };
}

export interface LocalRecord {
  id: string;
  idx: number;
  audioPath: string;
  fileName: string;
  source: string;
  processed: boolean;
}

declare global {
  interface Window {
    vani: {
      getAppInfo: () => Promise<{ name: string; version: string; edition: string; license: string; repository: string; privacy: StorageInfo }>;
      checkUpdate: () => Promise<UpdateCheckResult>;
      downloadUpdate: () => Promise<{ path: string; version: string; checksumVerified: boolean; signed: boolean; signatureStatus: string }>;
      cancelUpdateDownload: () => Promise<{ ok: boolean }>;
      installUpdate: () => Promise<{ deferred?: boolean; launched?: boolean; manualFallbackRequired?: boolean; filePath?: string; releaseUrl?: string; reason?: string }>;
      openExternalRelease: () => Promise<{ ok: boolean }>;
      onUpdateProgress: (cb: (data: UpdateProgress) => void) => () => void;

      getHardware: () => Promise<{ summary: string; hw: HardwareProfile; modelCfg: { mode: string; effectiveMode: string } }>;
      rerunHardware: () => Promise<{ hw: HardwareProfile; modelCfg: { mode: string; effectiveMode: string } }>;
      getModelStatus: () => Promise<ModelStatusInfo>;
      installModel: () => Promise<{ installed: boolean; valid: boolean }>;
      importModel: () => Promise<{ canceled?: boolean; installed?: boolean; valid?: boolean }>;
      onModelProgress: (cb: (p: { stage: string; pct: number; message?: string }) => void) => () => void;

      getPrivacySettings: () => Promise<{ settings: PrivacySettings; storage: StorageInfo }>;
      updatePrivacySettings: (patch: Partial<PrivacySettings>) => Promise<PrivacySettings>;
      clearLogs: () => Promise<{ ok: boolean; removed: number }>;
      clearTempAudio: () => Promise<{ ok: boolean; removed: number }>;
      clearSessions: (confirm: boolean) => Promise<{ ok: boolean }>;
      resetPreferences: () => Promise<PrivacySettings>;

      toggleBrowser: (show: boolean, splitRatio?: number) => Promise<{ browserVisible: boolean; splitRatio: number }>;
      resizeBrowser: (splitRatio: number) => Promise<number>;

      importLocalManifest: () => Promise<{ canceled: boolean; count?: number; records: LocalRecord[] }>;
      importLocalAudioFiles: () => Promise<{ canceled: boolean; count?: number; records: LocalRecord[] }>;
      getLocalRecords: () => Promise<LocalRecord[]>;
      clearLocalRecords: () => Promise<{ ok: boolean }>;
      exportResults: (format: "csv" | "json", rows?: HistoryEntry[]) => Promise<{ canceled: boolean; filePath?: string }>;

      startRunner: (opts: { sourceId: SourceId; verificationMode: VerificationMode; qualityMode: QualityMode; strictness: StrictnessMode }) => Promise<{ ok: boolean; error?: string }>;
      pauseRunner: () => Promise<{ ok: boolean }>;
      resumeRunner: () => Promise<{ ok: boolean }>;
      stopRunner: () => Promise<{ ok: boolean }>;
      getState: () => Promise<RunnerState>;
      onRunnerUpdate: (cb: (data: RunnerState) => void) => () => void;
  getAudioPreview: (id: string) => Promise<string | null>;

      onDecodeRequest: (cb: (req: { id: string; bytes: Uint8Array }) => void) => () => void;
      sendDecodedPcm: (id: string, pcmBytes: Uint8Array | null, error?: string) => void;
    };
  }
}

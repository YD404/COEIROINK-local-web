export interface StyleItem {
  styleId: number;
  styleName: string;
}

export interface SpeakerItem {
  speakerName: string;
  speakerUuid: string;
  styles: StyleItem[];
}

// COEIROINK の prosodyDetail 1モーラ分
// pitch はこのUI独自の高さ調整（半音単位）。prosodyDetail には含めず moraPitches として送る
export interface Mora {
  phoneme: string;
  hira: string;
  accent: number;
  pitch?: number;
}

export type Phrase = Mora[];

export const PROCESSING_ALGORITHMS = ['td-psola', 'world', 'resampling'] as const;
export type ProcessingAlgorithm = (typeof PROCESSING_ALGORITHMS)[number];

export interface SynthParams {
  speedScale: number;
  pitchScale: number;
  intonationScale: number;
  volumeScale: number;
  prePhonemeLength: number;
  postPhonemeLength: number;
  outputSamplingRate: number;
  // null はエンジン既定値
  pauseLength: number | null;
  startTrimBuffer: number | null;
  endTrimBuffer: number | null;
  pauseStartTrimBuffer: number | null;
  pauseEndTrimBuffer: number | null;
  processingAlgorithm: ProcessingAlgorithm | null;
}

export interface Line {
  id: string;
  text: string;
  speakerUuid: string;
  styleId: number;
  params: SynthParams;
  // null は未解析
  prosody: Phrase[] | null;
  // COEIROINK プロジェクトファイル (.cink) との往復保持用
  engineUuid?: string;
  presetUuid?: string;
  speakerName?: string;
  styleName?: string;
}

export interface LineAudio {
  key: string;
  url: string;
  blob: Blob;
}

export type DictionarySource = 'coeiroink' | 'web' | 'override';

export interface DictionaryEntry {
  uuid: string;
  word: string;
  yomi: string;
  accent: number;
  numMoras: number;
  moras?: Mora[];
  source?: DictionarySource;
}

export const DEFAULT_PARAMS: SynthParams = {
  speedScale: 1,
  pitchScale: 0,
  intonationScale: 1,
  volumeScale: 1,
  prePhonemeLength: 0.1,
  postPhonemeLength: 0.1,
  outputSamplingRate: 24000,
  pauseLength: null,
  startTrimBuffer: null,
  endTrimBuffer: null,
  pauseStartTrimBuffer: null,
  pauseEndTrimBuffer: null,
  processingAlgorithm: null,
};

export const PARAM_KEYS = Object.keys(DEFAULT_PARAMS) as (keyof SynthParams)[];

export const SAMPLING_RATES = [16000, 22050, 24000, 44100, 48000] as const;

export const isProcessingAlgorithm = (v: unknown): v is ProcessingAlgorithm =>
  typeof v === 'string' && (PROCESSING_ALGORITHMS as readonly string[]).includes(v);

// 保存データやプロジェクトファイルの不足・不正な値を既定値で補う
export const normalizeParams = (raw?: Partial<Record<keyof SynthParams, unknown>> | null): SynthParams => {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PARAMS };
  const result: Record<string, unknown> = { ...DEFAULT_PARAMS };
  for (const key of PARAM_KEYS) {
    const val = raw[key];
    if (val === undefined) continue;
    if (val === null || val === '') {
      result[key] = DEFAULT_PARAMS[key] === null ? null : DEFAULT_PARAMS[key];
      continue;
    }
    if (key === 'processingAlgorithm') {
      result[key] = isProcessingAlgorithm(val) ? val : DEFAULT_PARAMS.processingAlgorithm;
      continue;
    }
    const n = typeof val === 'number' ? val : Number(val);
    result[key] = Number.isFinite(n) ? n : DEFAULT_PARAMS[key];
  }
  return result as unknown as SynthParams;
};

export const newId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const makeLine = (
  speakerUuid = '',
  styleId = 0,
  text = '',
  params: SynthParams = DEFAULT_PARAMS,
): Line => ({
  id: newId(),
  text,
  speakerUuid,
  styleId,
  params: { ...params },
  prosody: null,
});

import type { DictionaryEntry, Line, Mora, Phrase, SpeakerItem } from './types';
import { isSymbolMora, moraPitches, toApiProsody } from './prosody';

export const QR_CODE_URL = '/api/qrcode';

export interface ServerInfo {
  version?: string;
  localIp: string;
  port: string;
  mobileUrl: string;
  ipUrl?: string;
  mdnsHost?: string;
  mdnsUrl?: string;
  mdnsActive?: boolean;
  mdnsConflict?: boolean;
  mdnsConflictIp?: string;
  mdnsError?: string;
  allowRemoteShutdown?: boolean;
  launchingCoeiroink?: boolean;
}

export interface ServerConfig {
  port: number;
  mdnsHost: string;
  mdnsUrl: string;
  mdnsActive: boolean;
  mdnsConflict: boolean;
  mdnsConflictIp?: string;
  mdnsError?: string;
  coeiroinkUrl: string;
  coeiroinkPath: string;
  autoLaunchCoeiroink: boolean;
  allowRemoteShutdown: boolean;
  speakerOrder: string[];
  styleOrders: Record<string, number[]>;
  configPath: string;
  runningPort: string;
  portEnvOverride: boolean;
  mdnsHostEnvOverride: boolean;
  urlEnvOverride: boolean;
  canPickFolder?: boolean;
  restartRequired?: boolean;
}

export interface SaveServerConfigInput {
  port: number | string;
  mdnsHost?: string;
  coeiroinkUrl: string;
  coeiroinkPath: string;
  autoLaunchCoeiroink: boolean;
  allowRemoteShutdown?: boolean;
  speakerOrder?: string[];
  styleOrders?: Record<string, number[]>;
}

export const iconUrl = (speakerUuid: string, styleId: number) =>
  `/api/icon/${encodeURIComponent(speakerUuid)}/${styleId}`;

const postJson = async (path: string, body: unknown, signal?: AbortSignal) => {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(`${res.status}`);
  return res;
};

// 接続できない場合は話者なし・offline=true を返す
export const fetchSpeakers = async (): Promise<{ speakers: SpeakerItem[]; offline: boolean }> => {
  try {
    const res = await fetch('/api/speakers');
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.json();
    return { speakers: Array.isArray(data) ? data : [], offline: false };
  } catch {
    return { speakers: [], offline: true };
  }
};

export const fetchServerInfo = async (signal?: AbortSignal): Promise<ServerInfo> => {
  const res = await fetch('/api/server_info', { signal });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
};

export const fetchServerConfig = async (signal?: AbortSignal): Promise<ServerConfig> => {
  const res = await fetch('/api/config', { signal });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
};

export interface PickFolderResponse {
  path?: string;
  cancelled: boolean;
  error?: string;
}

export const pickCoeiroinkFolder = async (initialPath: string): Promise<PickFolderResponse> => {
  const res = await fetch('/api/pick_folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initialPath }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data && typeof data.error === 'string' ? data.error : `フォルダを選択できませんでした (${res.status})`;
    throw new Error(msg);
  }
  return data as PickFolderResponse;
};

export const saveServerConfig = async (input: SaveServerConfigInput): Promise<ServerConfig> => {
  const res = await fetch('/api/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data && typeof data.error === 'string' ? data.error : `設定を保存できませんでした (${res.status})`;
    throw new Error(msg);
  }
  return data as ServerConfig;
};

export const estimateProsody = async (text: string, signal?: AbortSignal): Promise<Phrase[]> => {
  const res = await postJson('/api/estimate_prosody', { text }, signal);
  const data = await res.json();
  return Array.isArray(data?.detail) ? data.detail : [];
};

// 読みの編集: ひらがなからモーラ列を作り、1つのアクセント句にまとめる
export const estimateFromKana = async (kana: string, signal?: AbortSignal): Promise<Phrase> => {
  const res = await postJson('/api/estimate_prosody_from_kana', { text: kana }, signal);
  const data = await res.json();
  const detail: Phrase[] = Array.isArray(data?.detail) ? data.detail : [];
  return detail.flat().filter((m: Mora) => !isSymbolMora(m));
};

const OPTIONAL_PARAM_KEYS = [
  'pauseLength',
  'startTrimBuffer',
  'endTrimBuffer',
  'pauseStartTrimBuffer',
  'pauseEndTrimBuffer',
  'processingAlgorithm',
] as const;

export const synthesisPayload = (line: Line) => {
  const { params } = line;
  const payload: Record<string, unknown> = {
    speakerUuid: line.speakerUuid,
    styleId: line.styleId,
    text: line.text,
    speedScale: params.speedScale,
    pitchScale: params.pitchScale,
    intonationScale: params.intonationScale,
    volumeScale: params.volumeScale,
    prePhonemeLength: params.prePhonemeLength,
    postPhonemeLength: params.postPhonemeLength,
    outputSamplingRate: params.outputSamplingRate,
  };
  for (const k of OPTIONAL_PARAM_KEYS) {
    if (params[k] !== null) payload[k] = params[k];
  }
  if (line.prosody && line.prosody.length > 0) {
    payload.prosodyDetail = toApiProsody(line.prosody);
    // バックエンド独自のフィールド。あればモーラごとの高さを反映した合成に切り替わる
    const pitches = moraPitches(line.prosody);
    if (pitches) payload.moraPitches = pitches;
  }
  return payload;
};

export const synthesizeFromPayload = async (payload: Record<string, unknown>): Promise<Blob> => {
  const res = await postJson('/api/synthesis', payload);
  return res.blob();
};

export const synthesize = (line: Line): Promise<Blob> => synthesizeFromPayload(synthesisPayload(line));

export const shutdownServer = async (): Promise<void> => {
  await postJson('/api/shutdown', {});
};

export interface DictionaryResponse {
  entries: DictionaryEntry[];
  coeiroinkStorePath: string;
  coeiroinkStoreFound: boolean;
  localDictPath: string;
  synced: boolean;
  syncError?: string;
}

const parseDictionaryResponse = async (res: Response, fallbackMsg: string): Promise<DictionaryResponse> => {
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data && typeof data.error === 'string' ? data.error : `${fallbackMsg} (${res.status})`;
    throw new Error(msg);
  }
  return data as DictionaryResponse;
};

export const fetchDictionary = async (signal?: AbortSignal): Promise<DictionaryResponse> => {
  const res = await fetch('/api/dictionary', { signal });
  return parseDictionaryResponse(res, '辞書を読み込めませんでした');
};

export const saveDictionaryWord = async (entry: Omit<DictionaryEntry, 'uuid' | 'source'> & { uuid?: string }): Promise<DictionaryResponse> => {
  const res = await fetch('/api/dictionary/word', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  });
  return parseDictionaryResponse(res, '辞書を保存できませんでした');
};

export const deleteDictionaryWord = async (uuid: string): Promise<DictionaryResponse> => {
  const res = await fetch('/api/dictionary/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uuid }),
  });
  return parseDictionaryResponse(res, '辞書から削除できませんでした');
};

export const syncDictionary = async (): Promise<DictionaryResponse> => {
  const res = await fetch('/api/dictionary/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  return parseDictionaryResponse(res, '辞書を反映できませんでした');
};

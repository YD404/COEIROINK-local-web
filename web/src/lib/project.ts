import { isValidProsody, toApiProsody } from './prosody';
import { newId, normalizeParams } from './types';
import type { Line, Phrase, SpeakerItem } from './types';

export const DEFAULT_ENGINE_UUID = '7505c25c-3228-4bc3-8e1a-e66fd0680b83';
const DEFAULT_PAUSE_LENGTH = 0.1;
const DEFAULT_PROCESSING_ALGORITHM = 'td-psola';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CinkTextBox {
  textBoxUuid: string;
  engineUuid: string;
  speakerUuid: string;
  speakerName: string;
  styleId: number;
  styleName: string;
  text: string;
  prosodyDetail: { phoneme: string; hira: string; accent: number }[][];
  isEdited: boolean;
  speedScale: string;
  pitchScale: string;
  intonationScale: string;
  volumeScale: string;
  prePhonemeLength: string;
  postPhonemeLength: string;
  presetUuid: string;
  pauseLength: string;
  processingAlgorithm: string;
}

export interface CinkProject {
  projectFileVersion: string;
  textBoxes: CinkTextBox[];
  adjustedF0s: Record<string, unknown>;
}

const formatFixed2 = (value: number): string => (Number.isFinite(value) ? value.toFixed(2) : '0.00');

export const linesToProject = (lines: Line[], speakers: SpeakerItem[]): CinkProject => {
  const speakerMap = new Map(speakers.map((s) => [s.speakerUuid, s]));
  const usedUuids = new Set<string>();

  const textBoxes: CinkTextBox[] = lines.map((line) => {
    let textBoxUuid = UUID_RE.test(line.id) && !usedUuids.has(line.id) ? line.id : newId();
    while (usedUuids.has(textBoxUuid)) {
      textBoxUuid = newId();
    }
    usedUuids.add(textBoxUuid);

    const spk = speakerMap.get(line.speakerUuid);
    const st = spk?.styles.find((s) => s.styleId === line.styleId);
    const hasProsody = Boolean(line.prosody && line.prosody.length > 0);
    const prosodyDetail = hasProsody && line.prosody ? toApiProsody(line.prosody) : [];

    return {
      textBoxUuid,
      engineUuid: line.engineUuid || DEFAULT_ENGINE_UUID,
      speakerUuid: line.speakerUuid,
      speakerName: spk?.speakerName ?? line.speakerName ?? '',
      styleId: line.styleId,
      styleName: st?.styleName ?? line.styleName ?? '',
      text: line.text,
      prosodyDetail,
      isEdited: hasProsody,
      speedScale: formatFixed2(line.params.speedScale),
      pitchScale: formatFixed2(line.params.pitchScale),
      intonationScale: formatFixed2(line.params.intonationScale),
      volumeScale: formatFixed2(line.params.volumeScale),
      prePhonemeLength: formatFixed2(line.params.prePhonemeLength),
      postPhonemeLength: formatFixed2(line.params.postPhonemeLength),
      presetUuid: line.presetUuid || 'undefined',
      pauseLength: formatFixed2(line.params.pauseLength ?? DEFAULT_PAUSE_LENGTH),
      processingAlgorithm: line.params.processingAlgorithm ?? DEFAULT_PROCESSING_ALGORITHM,
    };
  });

  return {
    projectFileVersion: 'v2',
    textBoxes,
    adjustedF0s: {},
  };
};

export const linesToProjectJson = (lines: Line[], speakers: SpeakerItem[]): string =>
  JSON.stringify(linesToProject(lines, speakers));

export const projectJsonToLines = (src: string, speakers: SpeakerItem[]): Line[] => {
  const cleaned = src.replace(/^\uFEFF/, '');
  const parsed: unknown = JSON.parse(cleaned);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('invalid project');
  }

  const rawBoxes = (parsed as { textBoxes?: unknown }).textBoxes;
  if (!Array.isArray(rawBoxes)) {
    throw new Error('missing textBoxes');
  }

  const speakerByUuid = new Map(speakers.map((s) => [s.speakerUuid, s]));
  const speakerByName = new Map(speakers.map((s) => [s.speakerName, s]));
  const usedIds = new Set<string>();

  const lines: Line[] = [];
  for (const item of rawBoxes) {
    if (!item || typeof item !== 'object') continue;
    const box = item as Record<string, unknown>;

    const rawUuid = typeof box.speakerUuid === 'string' ? box.speakerUuid : '';
    const rawSpeakerName = typeof box.speakerName === 'string' ? box.speakerName : '';
    const rawStyleName = typeof box.styleName === 'string' ? box.styleName : '';
    let speakerUuid = rawUuid;
    let styleId = Number(box.styleId);

    const matched = speakerByUuid.get(rawUuid) ?? speakerByName.get(rawSpeakerName) ?? speakers[0];
    if (matched) {
      speakerUuid = matched.speakerUuid;
      const hasStyle = Number.isFinite(styleId) && matched.styles.some((s) => s.styleId === styleId);
      if (!hasStyle) {
        const byName = matched.styles.find((s) => s.styleName === rawStyleName);
        styleId = (byName ?? matched.styles[0])?.styleId ?? 0;
      }
    } else if (!Number.isFinite(styleId)) {
      styleId = 0;
    }

    const params = normalizeParams({
      speedScale: box.speedScale,
      pitchScale: box.pitchScale,
      intonationScale: box.intonationScale,
      volumeScale: box.volumeScale,
      prePhonemeLength: box.prePhonemeLength,
      postPhonemeLength: box.postPhonemeLength,
      outputSamplingRate: box.outputSamplingRate,
      pauseLength: box.pauseLength,
      startTrimBuffer: box.startTrimBuffer,
      endTrimBuffer: box.endTrimBuffer,
      pauseStartTrimBuffer: box.pauseStartTrimBuffer,
      pauseEndTrimBuffer: box.pauseEndTrimBuffer,
      processingAlgorithm: box.processingAlgorithm,
    });

    let prosody: Phrase[] | null = null;
    if (isValidProsody(box.prosodyDetail) && box.prosodyDetail.length > 0) {
      prosody = box.prosodyDetail.map((phrase) =>
        phrase.map((m) => ({
          phoneme: m.phoneme,
          hira: m.hira,
          accent: m.accent,
        })),
      );
    }

    const rawId = typeof box.textBoxUuid === 'string' ? box.textBoxUuid.trim() : '';
    let id = rawId && !usedIds.has(rawId) ? rawId : newId();
    while (usedIds.has(id)) {
      id = newId();
    }
    usedIds.add(id);

    lines.push({
      id,
      text: typeof box.text === 'string' ? box.text : '',
      speakerUuid,
      styleId,
      params,
      prosody,
      engineUuid: typeof box.engineUuid === 'string' && box.engineUuid ? box.engineUuid : undefined,
      presetUuid: typeof box.presetUuid === 'string' && box.presetUuid ? box.presetUuid : undefined,
      speakerName: rawSpeakerName || undefined,
      styleName: rawStyleName || undefined,
    });
  }

  return lines;
};

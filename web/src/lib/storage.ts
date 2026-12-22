import { isValidProsody } from './prosody';
import { newId, normalizeParams } from './types';
import type { Line } from './types';

export const STORAGE_KEYS = {
  lines: 'coeiroink-mobile-lines-v1',
} as const;

export const isLocalhostHost = (): boolean => {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
};

const readStorage = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorage = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage利用不可や容量超過時は無視
  }
};

export const loadSavedLines = (): Line[] | null => {
  const raw = readStorage(STORAGE_KEYS.lines);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const restored: Line[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const l = item as Partial<Line>;
      restored.push({
        id: typeof l.id === 'string' && l.id ? l.id : newId(),
        text: typeof l.text === 'string' ? l.text : '',
        speakerUuid: typeof l.speakerUuid === 'string' ? l.speakerUuid : '',
        styleId: typeof l.styleId === 'number' && Number.isFinite(l.styleId) ? l.styleId : 0,
        params: normalizeParams(l.params),
        prosody: isValidProsody(l.prosody) ? l.prosody : null,
        engineUuid: typeof l.engineUuid === 'string' && l.engineUuid ? l.engineUuid : undefined,
        presetUuid: typeof l.presetUuid === 'string' && l.presetUuid ? l.presetUuid : undefined,
        speakerName: typeof l.speakerName === 'string' && l.speakerName ? l.speakerName : undefined,
        styleName: typeof l.styleName === 'string' && l.styleName ? l.styleName : undefined,
      });
    }
    return restored.length > 0 ? restored : null;
  } catch {
    return null;
  }
};

export const saveLines = (lines: Line[]): void => {
  writeStorage(STORAGE_KEYS.lines, JSON.stringify(lines));
};

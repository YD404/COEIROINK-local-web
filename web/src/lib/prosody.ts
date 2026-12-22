import type { Mora, Phrase } from './types';

export const isPauseMora = (m: Mora) => m.phoneme === '_';
// 発音を持たない記号モーラ（、？ など）
export const isSymbolMora = (m: Mora) => !/[a-zA-Z]/.test(m.phoneme);
export const isSymbolPhrase = (p: Phrase) => p.length > 0 && p.every(isSymbolMora);

export const phraseReading = (p: Phrase) => p.map((m) => m.hira).join('');

// 保存データやプロジェクトファイルから読んだ韻律データの形を検証する
export const isValidProsody = (value: unknown): value is Phrase[] =>
  Array.isArray(value) &&
  value.every(
    (phrase) =>
      Array.isArray(phrase) &&
      phrase.every(
        (m) =>
          m !== null &&
          typeof m === 'object' &&
          typeof (m as Mora).phoneme === 'string' &&
          typeof (m as Mora).hira === 'string' &&
          typeof (m as Mora).accent === 'number',
      ),
  );

export const cloneProsody = (prosody: Phrase[]): Phrase[] =>
  prosody.map((phrase) => phrase.map((m) => ({ ...m })));

// API へ送る形に整形（UI独自の pitch は除く）
export const toApiProsody = (prosody: Phrase[]) =>
  prosody.map((p) => p.map(({ phoneme, hira, accent }) => ({ phoneme, hira, accent })));

// 発音のあるモーラごとの高さ（半音）。エンジンの moraDurations から pau を除いた並びと対応する
// 調整がなければ null
export const moraPitches = (prosody: Phrase[]): number[] | null => {
  const pitches = prosody.flat().filter((m) => !isSymbolMora(m)).map((m) => m.pitch ?? 0);
  return pitches.some((v) => v !== 0) ? pitches : null;
};

export const pauseMora = (): Mora => ({ phoneme: '_', hira: '、', accent: 0 });

interface Token {
  mora: Mora;
  start: boolean;
}

const toTokens = (prosody: Phrase[]): Token[] =>
  prosody.flatMap((p) => p.map((mora, i) => ({ mora, start: i === 0 })));

const fromTokens = (tokens: Token[]): Phrase[] => {
  const out: Phrase[] = [];
  let current: Phrase | null = null;
  let prevSymbol = false;
  for (const t of tokens) {
    if (isSymbolMora(t.mora)) {
      out.push([t.mora]);
      current = null;
      prevSymbol = true;
      continue;
    }
    if (!current || t.start || prevSymbol) {
      current = [];
      out.push(current);
    }
    current.push(t.mora);
    prevSymbol = false;
  }
  return out;
};

export type GapState = 'none' | 'split' | 'pause';

export type EditorItem =
  | { kind: 'phrase'; key: string; pIdx: number; start: number; phrase: Phrase }
  | { kind: 'mark'; key: string; phrase: Phrase }
  // from / to はモーラの通し番号。toggle=false は切り替え不可（行頭・記号直後のポーズ）
  | { kind: 'gap'; key: string; from: number; to: number; state: GapState; pausePIdx: number | null; toggle: boolean };

// 統合エディタ用のビュー: アクセント句と、その間の区切り（ポーズ含む）を並べる
export const buildEditorView = (prosody: Phrase[]): EditorItem[] => {
  const items: EditorItem[] = [];
  let offset = 0;
  let lastEnd = -1;
  let pendingPause: number | null = null;
  let blocked = false;
  const pushLonePause = () => {
    if (pendingPause === null) return;
    items.push({ kind: 'gap', key: `lp${pendingPause}`, from: -1, to: -1, state: 'pause', pausePIdx: pendingPause, toggle: false });
    pendingPause = null;
  };
  prosody.forEach((p, pIdx) => {
    const start = offset;
    offset += p.length;
    if (isSymbolPhrase(p)) {
      if (isPauseMora(p[0])) {
        if (pendingPause === null) pendingPause = pIdx;
      } else {
        pushLonePause();
        items.push({ kind: 'mark', key: `k${pIdx}`, phrase: p });
        blocked = true;
      }
      return;
    }
    if (lastEnd >= 0 && !blocked) {
      items.push({
        kind: 'gap',
        key: `g${pIdx}`,
        from: lastEnd,
        to: start,
        state: pendingPause !== null ? 'pause' : 'split',
        pausePIdx: pendingPause,
        toggle: true,
      });
      pendingPause = null;
    } else {
      pushLonePause();
    }
    items.push({ kind: 'phrase', key: `p${pIdx}`, pIdx, start, phrase: p });
    lastEnd = start + p.length - 1;
    blocked = false;
  });
  pushLonePause();
  return items;
};

export const nextGapState = (s: GapState): GapState =>
  s === 'none' ? 'split' : s === 'split' ? 'pause' : 'none';

export const setGap = (prosody: Phrase[], from: number, to: number, state: GapState): Phrase[] => {
  const tokens = toTokens(prosody);
  if (from < 0 || to <= from || to >= tokens.length) return prosody;
  const between = tokens.slice(from + 1, to);
  const keptPause = between.find((b) => isPauseMora(b.mora));
  const middle: Token[] =
    state === 'pause' ? [keptPause ?? { mora: pauseMora(), start: true }] : [];
  const next = { ...tokens[to], start: state !== 'none' };
  return fromTokens([...tokens.slice(0, from + 1), ...middle, next, ...tokens.slice(to + 1)]);
};

export const updateMora = (
  prosody: Phrase[],
  pIdx: number,
  mIdx: number,
  patch: Partial<Mora>,
): Phrase[] =>
  prosody.map((p, pi) =>
    pi !== pIdx ? p : p.map((m, mi) => (mi !== mIdx ? m : { ...m, ...patch })),
  );

export const toggleMoraAccent = (prosody: Phrase[], pIdx: number, mIdx: number): Phrase[] => {
  const target = prosody[pIdx]?.[mIdx];
  if (!target) return prosody;
  return updateMora(prosody, pIdx, mIdx, { accent: target.accent === 1 ? 0 : 1 });
};

export const replacePhrase = (prosody: Phrase[], pIdx: number, phrase: Phrase): Phrase[] =>
  prosody.map((p, pi) => (pi === pIdx ? phrase : p));

// 旧版で保存された length も合わせて消す
export const resetMoraTuning = (prosody: Phrase[]): Phrase[] =>
  prosody.map((p) => p.map(({ pitch, length, ...rest }: Mora & { length?: number }) => rest));

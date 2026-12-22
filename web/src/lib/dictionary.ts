import type { Mora } from './types';

// カタカナをひらがなへ変換（長音符「ー」は estimate_prosody_from_kana がそのまま解釈するため維持する）
export const katakanaToHiragana = (input: string): string =>
  input.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));

export const hiraganaToKatakana = (input: string): string =>
  input.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));

// COEIROINK v2 の辞書仕様に合わせ、accent (0 〜 moras.length - 1) から高低パターンを生成する
// accent === 0 は頭高（先頭のみ高）、1 <= accent <= moras.length - 1 は 1..accent が高
export const applyAccentPattern = (moras: Mora[], accent: number): Mora[] => {
  if (moras.length === 0) return moras;
  const clamped = Math.max(0, Math.min(accent, moras.length - 1));
  return moras.map((m, i) => ({
    phoneme: m.phoneme,
    hira: m.hira,
    accent: clamped === 0 ? (i === 0 ? 1 : 0) : i > 0 && i <= clamped ? 1 : 0,
  }));
};

// モーラ列の accent (0/1) から 0 始まりのアクセント核位置を推定する
export const detectAccentIndex = (moras: Mora[]): number => {
  if (moras.length === 0) return 0;
  if (moras[0].accent === 1) return 0;
  let lastHigh = 0;
  for (let i = 1; i < moras.length; i++) {
    if (moras[i].accent === 1) {
      lastHigh = i;
    } else if (lastHigh > 0) {
      break;
    }
  }
  return lastHigh;
};

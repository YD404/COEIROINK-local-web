// ダウンロード・ZIP作成・WAV連結

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

export const safeName = (s: string, max = 16) =>
  s.replace(/[\\/:*?"<>|\r\n\t]/g, '').trim().slice(0, max) || 'voice';

export const timestamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
};

const writeAscii = (view: DataView, offset: number, str: string) => {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
};

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

// 無圧縮(store)のZIPを作成する。ファイル名はUTF-8
export const makeZip = async (files: { name: string; blob: Blob }[]): Promise<Blob> => {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const data = new Uint8Array(await f.blob.arrayBuffer());
    const name = enc.encode(f.name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name as BlobPart, data as BlobPart);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    const entry = new Uint8Array(46 + name.length);
    entry.set(new Uint8Array(cd.buffer), 0);
    entry.set(name, 46);
    central.push(entry);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...(central as BlobPart[]), end.buffer], { type: 'application/zip' });
};

let cachedSilentWavUrl: string | null = null;

// iOS Safari で非同期の再生を許可させるための無音WAV（Data URIで生成しBlob URLのリークを防ぐ）
export const silentWavUrl = (): string => {
  if (cachedSilentWavUrl) return cachedSilentWavUrl;
  const v = new DataView(new ArrayBuffer(46));
  writeAscii(v, 0, 'RIFF');
  v.setUint32(4, 38, true);
  writeAscii(v, 8, 'WAVE');
  writeAscii(v, 12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  writeAscii(v, 36, 'data');
  v.setUint32(40, 2, true);
  const bytes = new Uint8Array(v.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  cachedSilentWavUrl = `data:audio/wav;base64,${btoa(bin)}`;
  return cachedSilentWavUrl;
};

interface WavInfo {
  fmt: Uint8Array;
  sampleRate: number;
  channels: number;
  bits: number;
  data: Uint8Array;
}

const readWav = async (blob: Blob): Promise<WavInfo> => {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf.length < 12) throw new Error('wav');
  const v = new DataView(buf.buffer);
  let p = 12;
  let fmt: Uint8Array | null = null;
  let data: Uint8Array | null = null;
  while (p + 8 <= buf.length) {
    const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]);
    const size = v.getUint32(p + 4, true);
    const bodyEnd = Math.min(buf.length, p + 8 + size);
    if (id === 'fmt ') fmt = buf.slice(p + 8, bodyEnd);
    if (id === 'data') data = buf.slice(p + 8, bodyEnd);
    p += 8 + size + (size % 2);
  }
  if (!fmt || fmt.length < 16 || !data) throw new Error('wav');
  const fv = new DataView(fmt.buffer);
  return {
    fmt,
    channels: fv.getUint16(2, true),
    sampleRate: fv.getUint32(4, true),
    bits: fv.getUint16(14, true),
    data,
  };
};

// 同一フォーマットのWAVを無音を挟んで連結する
export const concatWavs = async (blobs: Blob[], gapSeconds = 0.3): Promise<Blob> => {
  if (blobs.length === 0) throw new Error('empty');
  if (blobs.length === 1) return blobs[0];
  const wavs = await Promise.all(blobs.map(readWav));
  const first = wavs[0];
  if (wavs.some((w) => w.sampleRate !== first.sampleRate || w.channels !== first.channels || w.bits !== first.bits)) {
    throw new Error('format');
  }
  const blockAlign = (first.channels * first.bits) / 8;
  const gap = new Uint8Array(Math.round(first.sampleRate * gapSeconds) * blockAlign);
  const chunks: Uint8Array[] = [];
  wavs.forEach((w, i) => {
    if (i > 0) chunks.push(gap);
    chunks.push(w.data);
  });
  const dataSize = chunks.reduce((s, c) => s + c.length, 0);
  const header = new DataView(new ArrayBuffer(20 + first.fmt.length + 8));
  writeAscii(header, 0, 'RIFF');
  header.setUint32(4, 4 + 8 + first.fmt.length + 8 + dataSize, true);
  writeAscii(header, 8, 'WAVE');
  writeAscii(header, 12, 'fmt ');
  header.setUint32(16, first.fmt.length, true);
  new Uint8Array(header.buffer).set(first.fmt, 20);
  writeAscii(header, 20 + first.fmt.length, 'data');
  header.setUint32(24 + first.fmt.length, dataSize, true);
  return new Blob([header.buffer, ...(chunks as BlobPart[])], { type: 'audio/wav' });
};

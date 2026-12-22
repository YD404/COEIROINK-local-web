import { useCallback, useEffect, useRef, useState } from 'react';
import { synthesisPayload, synthesizeFromPayload } from '../lib/api';
import { silentWavUrl } from '../lib/files';
import type { Line, LineAudio } from '../lib/types';

interface UseAudioPlayerOptions {
  onError: (msg: string) => void;
  onSelectLine: (id: string) => void;
}

export const useAudioPlayer = ({ onError, onSelectLine }: UseAudioPlayerOptions) => {
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playingAll, setPlayingAll] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const unlockedRef = useRef(false);
  const playTokenRef = useRef(0);
  const cacheRef = useRef<Record<string, LineAudio>>({});

  useEffect(() => {
    const el = new Audio();
    audioRef.current = el;
    return () => {
      playTokenRef.current++;
      el.pause();
      el.src = '';
      audioRef.current = null;
      Object.values(cacheRef.current).forEach((entry) => URL.revokeObjectURL(entry.url));
      cacheRef.current = {};
    };
  }, []);

  const evictAudio = useCallback((id: string) => {
    const existing = cacheRef.current[id];
    if (!existing) return;
    URL.revokeObjectURL(existing.url);
    delete cacheRef.current[id];
  }, []);

  const clearAudioCache = useCallback(() => {
    Object.values(cacheRef.current).forEach((entry) => URL.revokeObjectURL(entry.url));
    cacheRef.current = {};
  }, []);

  const getAudio = useCallback(async (line: Line): Promise<LineAudio> => {
    const payload = synthesisPayload(line);
    const key = JSON.stringify(payload);
    const cached = cacheRef.current[line.id];
    if (cached && cached.key === key) return cached;

    setBusyIds((prev) => {
      const next = new Set(prev);
      next.add(line.id);
      return next;
    });
    try {
      const blob = await synthesizeFromPayload(payload);
      const entry: LineAudio = { key, blob, url: URL.createObjectURL(blob) };
      const prev = cacheRef.current[line.id];
      if (prev) URL.revokeObjectURL(prev.url);
      cacheRef.current[line.id] = entry;
      return entry;
    } finally {
      setBusyIds((prev) => {
        if (!prev.has(line.id)) return prev;
        const next = new Set(prev);
        next.delete(line.id);
        return next;
      });
    }
  }, []);

  // iOS Safari では最初のタップ内で一度再生しておく必要がある
  const unlockAudio = useCallback(() => {
    const el = audioRef.current;
    if (!el || unlockedRef.current) return;
    unlockedRef.current = true;
    el.src = silentWavUrl();
    el.play().catch(() => {});
  }, []);

  const playUrl = useCallback(
    (url: string) =>
      new Promise<void>((resolve) => {
        const el = audioRef.current;
        if (!el) return resolve();
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          el.onended = null;
          el.onpause = null;
          el.onerror = null;
          resolve();
        };
        el.onended = done;
        el.onpause = done;
        el.onerror = done;
        el.src = url;
        el.play().catch(done);
      }),
    [],
  );

  const stop = useCallback(() => {
    playTokenRef.current++;
    audioRef.current?.pause();
    setPlayingId(null);
    setPlayingAll(false);
  }, []);

  const playLine = useCallback(
    async (line: Line | undefined) => {
      unlockAudio();
      if (!line || !line.text.trim()) return;
      const token = ++playTokenRef.current;
      audioRef.current?.pause();
      setPlayingAll(false);
      try {
        const audio = await getAudio(line);
        if (token !== playTokenRef.current) return;
        setPlayingId(line.id);
        await playUrl(audio.url);
      } catch {
        onError('音声合成に失敗しました');
      } finally {
        if (token === playTokenRef.current) setPlayingId(null);
      }
    },
    [getAudio, onError, playUrl, unlockAudio],
  );

  const playAll = useCallback(
    async (lines: Line[]) => {
      unlockAudio();
      const targets = lines.filter((l) => l.text.trim());
      if (targets.length === 0) return;
      const token = ++playTokenRef.current;
      audioRef.current?.pause();
      setPlayingAll(true);
      try {
        for (const line of targets) {
          const audio = await getAudio(line);
          if (token !== playTokenRef.current) return;
          onSelectLine(line.id);
          setPlayingId(line.id);
          await playUrl(audio.url);
          if (token !== playTokenRef.current) return;
        }
      } catch {
        onError('音声合成に失敗しました');
      } finally {
        if (token === playTokenRef.current) {
          setPlayingAll(false);
          setPlayingId(null);
        }
      }
    },
    [getAudio, onError, onSelectLine, playUrl, unlockAudio],
  );

  return {
    busyIds,
    playingId,
    playingAll,
    getAudio,
    playLine,
    playAll,
    stop,
    evictAudio,
    clearAudioCache,
  };
};

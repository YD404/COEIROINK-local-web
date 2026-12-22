import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Fab, IconButton, Snackbar, Stack, Tab, Tabs, Typography } from '@mui/material';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import TuneIcon from '@mui/icons-material/Tune';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import CloseIcon from '@mui/icons-material/Close';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import NotesIcon from '@mui/icons-material/Notes';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import RefreshIcon from '@mui/icons-material/Refresh';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import SettingsIcon from '@mui/icons-material/Settings';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import { TopAppBar } from '../components/TopAppBar';
import { QrDialog } from '../components/QrDialog';
import { SettingsDialog } from '../components/SettingsDialog';
import { DictionaryDialog } from '../components/DictionaryDialog';
import { CharacterPicker } from '../components/CharacterPicker';
import { LineList } from '../components/LineList';
import { ProsodyEditor } from '../components/ProsodyEditor';
import { ParamPanel, QuickParams } from '../components/ParamPanel';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import { DEFAULT_PARAMS, makeLine, newId } from '../lib/types';
import type { Line, Mora, Phrase, SpeakerItem, SynthParams } from '../lib/types';
import { estimateFromKana, estimateProsody, fetchServerInfo, fetchSpeakers, shutdownServer } from '../lib/api';
import type { ServerConfig } from '../lib/api';
import { cloneProsody, GapState, replacePhrase, resetMoraTuning, setGap, toggleMoraAccent, updateMora } from '../lib/prosody';
import { linesToProjectJson, projectJsonToLines } from '../lib/project';
import { concatWavs, downloadBlob, makeZip, safeName, timestamp } from '../lib/files';
import { isLocalhostHost, loadSavedLines, saveLines } from '../lib/storage';
import { m3Colors, shapeScale } from '../theme/materialTheme';

interface Snack {
  msg: string;
  error?: boolean;
}

export default function Home() {
  const [speakers, setSpeakers] = useState<SpeakerItem[]>([]);
  const [offline, setOffline] = useState(false);
  const [loadingSpeakers, setLoadingSpeakers] = useState(true);
  const [lines, setLines] = useState<Line[]>(() => [makeLine('', 0, 'こんにちは')]);
  const [selectedId, setSelectedId] = useState<string>(() => lines[0].id);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [mode, setMode] = useState<'prosody' | 'params'>('prosody');
  const [progress, setProgress] = useState<number | null>(null);
  const [snack, setSnack] = useState<Snack | null>(null);
  const [isLocalhost, setIsLocalhost] = useState(false);
  const [allowRemoteShutdown, setAllowRemoteShutdown] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const [dictionaryOpen, setDictionaryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [applyAllOpen, setApplyAllOpen] = useState(false);
  const [shutdownOpen, setShutdownOpen] = useState(false);
  const [shuttingDown, setShuttingDown] = useState(false);
  const [serverStopped, setServerStopped] = useState(false);

  const restoredRef = useRef(false);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const speakerMap = useMemo(() => new Map(speakers.map((s) => [s.speakerUuid, s])), [speakers]);
  const selected = useMemo(() => lines.find((l) => l.id === selectedId) ?? lines[0], [lines, selectedId]);
  const selectedIdRef = useRef(selected?.id ?? '');
  selectedIdRef.current = selected?.id ?? '';

  const fail = useCallback((msg: string) => setSnack({ msg, error: true }), []);
  const clearFocus = useCallback(() => setFocusId(null), []);
  const openQr = useCallback(() => setQrOpen(true), []);
  const closeQr = useCallback(() => setQrOpen(false), []);
  const openDictionary = useCallback(() => setDictionaryOpen(true), []);
  const closeDictionary = useCallback(() => setDictionaryOpen(false), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const notify = useCallback((msg: string, error?: boolean) => setSnack({ msg, error }), []);
  const openApplyAll = useCallback(() => setApplyAllOpen(true), []);
  const closeApplyAll = useCallback(() => setApplyAllOpen(false), []);
  const openShutdown = useCallback(() => setShutdownOpen(true), []);
  const closeShutdown = useCallback(() => setShutdownOpen(false), []);

  const {
    busyIds,
    playingId,
    playingAll,
    getAudio,
    playLine: playAudioLine,
    playAll: playAllLines,
    stop,
    evictAudio,
    clearAudioCache,
  } = useAudioPlayer({ onError: fail, onSelectLine: setSelectedId });

  // ---- 初期化 ----
  const loadSpeakers = useCallback(async () => {
    setServerStopped(false);
    setLoadingSpeakers(true);
    const res = await fetchSpeakers();
    setSpeakers(res.speakers);
    setOffline(res.offline);
    setLoadingSpeakers(false);
  }, []);

  const handleShutdown = useCallback(async () => {
    setShuttingDown(true);
    stop();
    try {
      await shutdownServer();
    } catch {
      // サーバー停止による接続切断は正常終了として扱う
    } finally {
      setShuttingDown(false);
      setShutdownOpen(false);
      setServerStopped(true);
    }
  }, [stop]);

  useEffect(() => {
    const saved = loadSavedLines();
    if (saved) {
      setLines(saved);
      setSelectedId(saved[0].id);
    }
    restoredRef.current = true;
    loadSpeakers();
  }, [loadSpeakers]);

  // PC（localhost）判定と起動時のQRダイアログ自動表示、リモート終了可否の取得
  useEffect(() => {
    const local = isLocalhostHost();
    setIsLocalhost(local);
    if (local) {
      setQrOpen(true);
    }
    const controller = new AbortController();
    fetchServerInfo(controller.signal)
      .then((info) => {
        if (!controller.signal.aborted && typeof info.allowRemoteShutdown === 'boolean') {
          setAllowRemoteShutdown(info.allowRemoteShutdown);
        }
      })
      .catch(() => {
        // 取得失敗時は既定値のままにする
      });
    return () => controller.abort();
  }, []);

  // COEIROINK同時起動の立ち上がり待ち中は自動で再接続を試みる
  useEffect(() => {
    if (!offline || loadingSpeakers || serverStopped) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      try {
        const info = await fetchServerInfo();
        if (!active || !info.launchingCoeiroink) return;
        const res = await fetchSpeakers();
        if (!active) return;
        if (!res.offline) {
          setSpeakers(res.speakers);
          setOffline(false);
          return;
        }
        timer = setTimeout(poll, 2000);
      } catch {
        // サーバー未応答時は自動リトライを止める
      }
    };
    timer = setTimeout(poll, 2000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [offline, loadingSpeakers, serverStopped]);

  // 話者未設定・存在しない話者の行を先頭話者で補完
  useEffect(() => {
    if (speakers.length === 0) return;
    setLines((prev) => {
      let changed = false;
      const next = prev.map((l) => {
        if (speakerMap.has(l.speakerUuid)) return l;
        changed = true;
        return { ...l, speakerUuid: speakers[0].speakerUuid, styleId: speakers[0].styles[0]?.styleId ?? 0 };
      });
      return changed ? next : prev;
    });
  }, [speakers, speakerMap]);

  // 自動保存
  useEffect(() => {
    if (!restoredRef.current) return;
    const t = setTimeout(() => saveLines(lines), 500);
    return () => clearTimeout(t);
  }, [lines]);

  // ---- 行の操作 ----
  const updateLine = useCallback((id: string, fn: (l: Line) => Line) => {
    setLines((prev) => prev.map((l) => (l.id === id ? fn(l) : l)));
  }, []);

  const updateSelectedProsody = useCallback(
    (fn: (p: Phrase[]) => Phrase[]) => {
      const targetId = selectedIdRef.current;
      updateLine(targetId, (l) => (l.prosody ? { ...l, prosody: fn(l.prosody) } : l));
    },
    [updateLine],
  );

  const onChangeText = useCallback(
    (id: string, text: string) => updateLine(id, (l) => ({ ...l, text, prosody: null })),
    [updateLine],
  );

  const onSplit = useCallback((id: string, parts: string[]) => {
    if (!linesRef.current.some((l) => l.id === id)) return;
    const addedIds = parts.slice(1).map(() => newId());
    setLines((prev) => {
      const i = prev.findIndex((l) => l.id === id);
      if (i < 0) return prev;
      const base = prev[i];
      const head = { ...base, text: parts[0], prosody: parts[0] === base.text ? base.prosody : null };
      const added = parts.slice(1).map((t, idx) => ({
        ...makeLine(base.speakerUuid, base.styleId, t, base.params),
        id: addedIds[idx],
      }));
      return [...prev.slice(0, i), head, ...added, ...prev.slice(i + 1)];
    });
    const lastId = addedIds[addedIds.length - 1];
    if (lastId) {
      setSelectedId(lastId);
      setFocusId(lastId);
    }
  }, []);

  const onRemove = useCallback(
    (id: string, focusPrev?: boolean) => {
      const cur = linesRef.current;
      if (cur.length <= 1) return;
      const i = cur.findIndex((l) => l.id === id);
      if (i < 0) return;
      const neighbor = cur[i > 0 ? i - 1 : 1];
      evictAudio(id);
      setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.id !== id)));
      if (id === selectedIdRef.current || focusPrev) {
        setSelectedId(neighbor.id);
        if (focusPrev) setFocusId(neighbor.id);
      }
    },
    [evictAudio],
  );

  const onDuplicate = useCallback((id: string) => {
    if (!linesRef.current.some((l) => l.id === id)) return;
    const copyId = newId();
    setLines((prev) => {
      const i = prev.findIndex((l) => l.id === id);
      if (i < 0) return prev;
      const src = prev[i];
      const copy: Line = {
        ...src,
        id: copyId,
        params: { ...src.params },
        prosody: src.prosody ? cloneProsody(src.prosody) : null,
      };
      return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
    });
    setSelectedId(copyId);
  }, []);

  const onMove = useCallback((id: string, delta: number) => {
    setLines((prev) => {
      const i = prev.findIndex((l) => l.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }, []);

  const onReorder = useCallback((fromIndex: number, toIndex: number) => {
    setLines((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const onAdd = useCallback(() => {
    const newLineId = newId();
    setLines((prev) => {
      const base = prev[prev.length - 1];
      const line: Line = {
        ...makeLine(base?.speakerUuid, base?.styleId, '', base?.params ?? DEFAULT_PARAMS),
        id: newLineId,
      };
      return [...prev, line];
    });
    setSelectedId(newLineId);
    setFocusId(newLineId);
  }, []);

  // ---- 韻律推定（選択行のテキスト変更から少し待って実行） ----
  useEffect(() => {
    if (!selected || selected.prosody !== null || !selected.text.trim() || loadingSpeakers || offline) return;
    const { id, text } = selected;
    const controller = new AbortController();
    const t = setTimeout(async () => {
      try {
        const prosody = await estimateProsody(text, controller.signal);
        if (!controller.signal.aborted) {
          updateLine(id, (l) => (l.text === text && l.prosody === null ? { ...l, prosody } : l));
        }
      } catch (e: unknown) {
        if (controller.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
        fail('読みの解析に失敗しました');
      }
    }, 500);
    return () => {
      controller.abort();
      clearTimeout(t);
    };
  }, [selected?.id, selected?.text, selected?.prosody, offline, loadingSpeakers, updateLine, fail]);

  // ---- 再生 ----
  const playLine = useCallback(
    (id: string) => {
      const line = linesRef.current.find((l) => l.id === id);
      void playAudioLine(line);
    },
    [playAudioLine],
  );

  const playAll = useCallback(() => {
    void playAllLines(linesRef.current);
  }, [playAllLines]);

  // ---- ダウンロード ----
  const fileNameOf = useCallback(
    (line: Line, index: number) => {
      const spk = speakerMap.get(line.speakerUuid);
      return `${String(index + 1).padStart(3, '0')}_${safeName(spk?.speakerName ?? '', 12)}_${safeName(line.text)}.wav`;
    },
    [speakerMap],
  );

  const downloadLine = useCallback(
    async (id: string) => {
      const index = linesRef.current.findIndex((l) => l.id === id);
      const line = index >= 0 ? linesRef.current[index] : undefined;
      if (!line || !line.text.trim()) return;
      try {
        const a = await getAudio(line);
        downloadBlob(a.blob, fileNameOf(line, index));
      } catch {
        fail('音声合成に失敗しました');
      }
    },
    [fail, fileNameOf, getAudio],
  );

  const synthesizeAll = useCallback(async () => {
    const targets = linesRef.current.map((l, i) => ({ l, i })).filter(({ l }) => l.text.trim());
    const out: { name: string; blob: Blob }[] = [];
    setProgress(0);
    try {
      for (let n = 0; n < targets.length; n++) {
        const { l, i } = targets[n];
        const a = await getAudio(l);
        out.push({ name: fileNameOf(l, i), blob: a.blob });
        setProgress((n + 1) / targets.length);
      }
      return out;
    } finally {
      setProgress(null);
    }
  }, [fileNameOf, getAudio]);

  const downloadZip = useCallback(async () => {
    try {
      const files = await synthesizeAll();
      if (files.length === 0) return;
      downloadBlob(await makeZip(files), `coeiroink_${timestamp()}.zip`);
    } catch {
      fail('一括ダウンロードに失敗しました');
    }
  }, [fail, synthesizeAll]);

  const downloadJoined = useCallback(async () => {
    try {
      const files = await synthesizeAll();
      if (files.length === 0) return;
      downloadBlob(await concatWavs(files.map((f) => f.blob)), `coeiroink_${timestamp()}.wav`);
    } catch (e: unknown) {
      const msg = e instanceof Error && e.message === 'format'
        ? 'サンプリングレートを揃えてください'
        : '一括ダウンロードに失敗しました';
      fail(msg);
    }
  }, [fail, synthesizeAll]);

  // ---- プロジェクト (.cink) ----
  const saveProject = useCallback(async () => {
    try {
      let targetLines = linesRef.current;
      if (!offline) {
        const missing = targetLines.filter((l) => l.prosody === null && l.text.trim());
        if (missing.length > 0) {
          setProgress(0);
          try {
            const estimated = new Map<string, Phrase[]>();
            for (let i = 0; i < missing.length; i++) {
              const line = missing[i];
              try {
                const prosody = await estimateProsody(line.text);
                if (prosody.length > 0) estimated.set(line.id, prosody);
              } catch {
                // 解析に失敗した行は空の prosodyDetail として書き出す
              }
              setProgress((i + 1) / missing.length);
            }
            if (estimated.size > 0) {
              targetLines = targetLines.map((l) => {
                const p = estimated.get(l.id);
                return p && l.prosody === null ? { ...l, prosody: p } : l;
              });
              setLines((prev) =>
                prev.map((l) => {
                  const p = estimated.get(l.id);
                  return p && l.prosody === null ? { ...l, prosody: p } : l;
                }),
              );
            }
          } finally {
            setProgress(null);
          }
        }
      }
      const json = linesToProjectJson(targetLines, speakers);
      downloadBlob(new Blob([json], { type: 'application/octet-stream' }), `coeiroink_${timestamp()}.cink`);
    } catch {
      fail('プロジェクトを保存できませんでした');
    }
  }, [fail, offline, speakers]);

  const openProject = useCallback(
    async (file: File) => {
      try {
        const loaded = projectJsonToLines(await file.text(), speakers);
        if (loaded.length === 0) throw new Error('empty');
        stop();
        clearAudioCache();
        setLines(loaded);
        setSelectedId(loaded[0].id);
        setSnack({ msg: `${loaded.length}行` });
      } catch {
        fail('プロジェクトを読み込めませんでした');
      }
    },
    [clearAudioCache, fail, speakers, stop],
  );

  const handleConfigSaved = useCallback(
    (saved: ServerConfig, _urlChanged: boolean) => {
      setAllowRemoteShutdown(saved.allowRemoteShutdown);
      setSnack({
        msg: saved.restartRequired ? '設定を保存しました（ポート変更は次回起動時に反映）' : '設定を保存しました',
      });
      void loadSpeakers();
    },
    [loadSpeakers],
  );

  // ---- 話者・パラメータ・韻律のハンドラ ----
  const onSelectSpeaker = useCallback(
    (speakerUuid: string, styleId: number) => {
      updateLine(selectedIdRef.current, (l) => ({ ...l, speakerUuid, styleId }));
    },
    [updateLine],
  );

  // 描画時点の params ではなく最新の状態に重ねる。素早く別のスライダーへ移っても前の変更が消えない
  const onChangeParams = useCallback(
    (patch: Partial<SynthParams>) => {
      updateLine(selectedIdRef.current, (l) => ({ ...l, params: { ...l.params, ...patch } }));
    },
    [updateLine],
  );

  const onApplyAllParams = useCallback(() => {
    const current = linesRef.current.find((l) => l.id === selectedIdRef.current) ?? linesRef.current[0];
    if (!current) return;
    const snapshot = { ...current.params };
    const count = linesRef.current.length;
    setLines((prev) => prev.map((l) => ({ ...l, params: { ...snapshot } })));
    setApplyAllOpen(false);
    setSnack({ msg: `${count}行に適用` });
  }, []);

  const onToggleAccent = useCallback(
    (p: number, m: number) => updateSelectedProsody((pr) => toggleMoraAccent(pr, p, m)),
    [updateSelectedProsody],
  );

  const onChangeMora = useCallback(
    (p: number, m: number, patch: Partial<Mora>) => updateSelectedProsody((pr) => updateMora(pr, p, m, patch)),
    [updateSelectedProsody],
  );

  const onSetGap = useCallback(
    (from: number, to: number, st: GapState) => updateSelectedProsody((pr) => setGap(pr, from, to, st)),
    [updateSelectedProsody],
  );

  const onResetTuning = useCallback(
    () => updateSelectedProsody(resetMoraTuning),
    [updateSelectedProsody],
  );

  const onEditReading = useCallback(
    async (p: number, kana: string) => {
      try {
        const phrase = await estimateFromKana(kana);
        if (phrase.length === 0) throw new Error('empty');
        updateSelectedProsody((pr) => replacePhrase(pr, p, phrase));
      } catch (e) {
        fail('ひらがなで入力してください');
        throw e;
      }
    },
    [fail, updateSelectedProsody],
  );

  // ---- 調声パネル ----
  const renderProsody = () => {
    if (!selected.text.trim()) {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6, color: m3Colors.outline }}>
          <NotesIcon sx={{ fontSize: 48 }} aria-label="テキスト未入力" />
        </Box>
      );
    }
    if (!selected.prosody) {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress aria-label="解析中" />
        </Box>
      );
    }
    return (
      <ProsodyEditor
        key={selected.id}
        prosody={selected.prosody}
        onToggleAccent={onToggleAccent}
        onChangeMora={onChangeMora}
        onSetGap={onSetGap}
        onResetTuning={onResetTuning}
        onEditReading={onEditReading}
      />
    );
  };

  const renderTunePanel = () => {
    if (!selected) return null;
    if (mode === 'params') {
      return (
        <ParamPanel
          params={selected.params}
          onChange={onChangeParams}
          onApplyAll={openApplyAll}
        />
      );
    }
    return (
      <Stack spacing={2}>
        <QuickParams params={selected.params} onChange={onChangeParams} />
        <Divider />
        {renderProsody()}
      </Stack>
    );
  };

  const fabBusy = busyIds.has(selected?.id ?? '');
  const fabPlaying = playingId === selected?.id;

  return (
    <Box sx={{ minHeight: '100dvh', pb: 12 }}>
      <TopAppBar
        offline={offline}
        serverStopped={serverStopped}
        playingAll={playingAll}
        onPlayAll={playAll}
        onStop={stop}
        onSaveProject={saveProject}
        onDownloadZip={downloadZip}
        onDownloadJoined={downloadJoined}
        onOpenProject={openProject}
        onOpenDictionary={openDictionary}
        onOpenSettings={openSettings}
        onOpenQr={!serverStopped ? openQr : undefined}
        onShutdown={(isLocalhost || allowRemoteShutdown) && !serverStopped ? openShutdown : undefined}
        progress={progress}
      />

      {serverStopped ? (
        <Card
          role="status"
          sx={{
            mx: { xs: 2, sm: 'auto' },
            mt: 6,
            maxWidth: 480,
            p: 4,
            textAlign: 'center',
          }}
        >
          <Stack spacing={2} sx={{ alignItems: 'center' }}>
            <PowerSettingsNewIcon sx={{ fontSize: 56, color: m3Colors.onSurfaceVariant }} />
            <Typography variant="titleMedium" component="p">
              サーバーを終了しました
            </Typography>
            <Typography variant="bodyMedium" sx={{ color: m3Colors.onSurfaceVariant }}>
              このタブは閉じてかまいません。再び使うときはPCからアプリを起動してください。
            </Typography>
            <Button variant="outlined" startIcon={<RefreshIcon />} onClick={loadSpeakers}>
              再接続
            </Button>
          </Stack>
        </Card>
      ) : offline && !loadingSpeakers ? (
        <Card
          role="alert"
          sx={{
            mx: { xs: 2, sm: 'auto' },
            mt: 6,
            maxWidth: 480,
            p: 4,
            textAlign: 'center',
            backgroundColor: m3Colors.errorContainer,
            color: m3Colors.onErrorContainer,
          }}
        >
          <Stack spacing={2} sx={{ alignItems: 'center' }}>
            <CloudOffIcon sx={{ fontSize: 56, color: m3Colors.onErrorContainer }} />
            <Typography variant="titleMedium" component="p">
              PCでCOEIROINKを起動してください
            </Typography>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button variant="contained" startIcon={<RefreshIcon />} onClick={loadSpeakers}>
                再接続
              </Button>
              <Button variant="outlined" startIcon={<SettingsIcon />} onClick={openSettings}>
                設定
              </Button>
              <Button variant="outlined" startIcon={<QrCode2Icon />} onClick={openQr}>
                QRコード
              </Button>
              {(isLocalhost || allowRemoteShutdown) && (
                <Button variant="outlined" startIcon={<PowerSettingsNewIcon />} onClick={openShutdown}>
                  サーバー終了
                </Button>
              )}
            </Stack>
          </Stack>
        </Card>
      ) : (
        <Box
          component="main"
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 5fr) minmax(0, 6fr)' },
            gap: 2,
            maxWidth: 1280,
            mx: 'auto',
            pt: 1.5,
            px: { xs: 0, md: 2 },
          }}
        >
          <Stack spacing={1} sx={{ minWidth: 0 }}>
            <CharacterPicker
              speakers={speakers}
              offline={offline}
              loading={loadingSpeakers}
              speakerUuid={selected?.speakerUuid ?? ''}
              styleId={selected?.styleId ?? 0}
              onSelect={onSelectSpeaker}
              onRefresh={loadSpeakers}
            />
            <Card
              sx={{
                mx: { xs: 2, md: 0 },
                p: 0.5,
                maxHeight: { xs: '38dvh', md: 'calc(100dvh - 300px)' },
                overflowY: 'auto',
              }}
            >
              <LineList
                lines={lines}
                speakerMap={speakerMap}
                offline={offline}
                selectedId={selected?.id ?? ''}
                focusId={focusId}
                onFocused={clearFocus}
                busyIds={busyIds}
                playingId={playingId}
                onSelect={setSelectedId}
                onChangeText={onChangeText}
                onSplit={onSplit}
                onRemove={onRemove}
                onDuplicate={onDuplicate}
                onMove={onMove}
                onReorder={onReorder}
                onPlay={playLine}
                onStop={stop}
                onDownload={downloadLine}
                onAdd={onAdd}
              />
            </Card>
          </Stack>

          <Card
            component="section"
            aria-label="調声"
            sx={{
              mx: { xs: 2, md: 0 },
              alignSelf: 'start',
              position: { md: 'sticky' },
              top: { md: 80 },
            }}
          >
            <Tabs value={mode} onChange={(_, v) => setMode(v)} variant="fullWidth" aria-label="調声">
              <Tab value="prosody" icon={<GraphicEqIcon />} iconPosition="start" label="調声" />
              <Tab value="params" icon={<TuneIcon />} iconPosition="start" label="パラメータ" />
            </Tabs>
            <Box sx={{ p: { xs: 1.5, sm: 2 } }}>{renderTunePanel()}</Box>
          </Card>
        </Box>
      )}

      <Fab
        aria-label={fabPlaying ? '停止' : '再生'}
        disabled={offline || serverStopped || fabBusy || !selected?.text.trim()}
        onClick={() => (fabPlaying ? stop() : playLine(selected.id))}
        sx={{ position: 'fixed', right: 16, bottom: 16, zIndex: 1050 }}
      >
        {fabBusy ? <CircularProgress size={24} /> : fabPlaying ? <StopIcon /> : <PlayArrowIcon />}
      </Fab>

      <Dialog
        open={applyAllOpen}
        onClose={closeApplyAll}
        maxWidth="xs"
        fullWidth
        slotProps={{
          paper: {
            sx: {
              borderRadius: `${shapeScale.extraLarge}px`,
              backgroundColor: m3Colors.surfaceContainerHigh,
              color: m3Colors.onSurface,
              p: 1,
            },
          },
        }}
      >
        <DialogTitle>全行に適用しますか</DialogTitle>
        <DialogContent>
          <Typography variant="bodyMedium" sx={{ color: m3Colors.onSurfaceVariant }}>
            {`全${lines.length}行のパラメータを、選択中の行の設定で上書きします。`}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 1 }}>
          <Button onClick={closeApplyAll}>キャンセル</Button>
          <Button variant="contained" onClick={onApplyAllParams}>
            適用する
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={shutdownOpen}
        onClose={shuttingDown ? undefined : closeShutdown}
        maxWidth="xs"
        fullWidth
        slotProps={{
          paper: {
            sx: {
              borderRadius: `${shapeScale.extraLarge}px`,
              backgroundColor: m3Colors.surfaceContainerHigh,
              color: m3Colors.onSurface,
              p: 1,
            },
          },
        }}
      >
        <DialogTitle>サーバーを終了しますか</DialogTitle>
        <DialogContent>
          <Typography variant="bodyMedium" sx={{ color: m3Colors.onSurfaceVariant }}>
            バックグラウンドで動いている操作サーバーを停止します。再び使うときはPCからアプリを起動してください。
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2, pb: 1 }}>
          <Button onClick={closeShutdown} disabled={shuttingDown}>
            キャンセル
          </Button>
          <Button variant="contained" onClick={handleShutdown} disabled={shuttingDown}>
            終了する
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(snack)}
        autoHideDuration={4000}
        onClose={() => setSnack(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 88 } }}
        message={
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {snack?.error && <ErrorOutlineIcon sx={{ color: m3Colors.inverseError }} />}
            <span>{snack?.msg}</span>
          </Stack>
        }
        action={
          <IconButton aria-label="閉じる" onClick={() => setSnack(null)} sx={{ color: m3Colors.inverseOnSurface }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        }
      />

      <DictionaryDialog
        open={dictionaryOpen}
        offline={offline}
        speakerUuid={selected?.speakerUuid ?? ''}
        styleId={selected?.styleId ?? 0}
        onClose={closeDictionary}
        onNotify={notify}
        onDictionaryChanged={clearAudioCache}
      />

      <SettingsDialog
        open={settingsOpen}
        speakers={speakers}
        offline={offline}
        onClose={closeSettings}
        onSaved={handleConfigSaved}
      />

      <QrDialog open={qrOpen} onClose={closeQr} />
    </Box>
  );
}

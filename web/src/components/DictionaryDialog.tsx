import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import SyncIcon from '@mui/icons-material/Sync';
import SearchIcon from '@mui/icons-material/Search';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  deleteDictionaryWord,
  estimateFromKana,
  fetchDictionary,
  saveDictionaryWord,
  syncDictionary,
  synthesizeFromPayload,
} from '../lib/api';
import { applyAccentPattern, detectAccentIndex, hiraganaToKatakana, katakanaToHiragana } from '../lib/dictionary';
import { silentWavUrl } from '../lib/files';
import { DEFAULT_PARAMS } from '../lib/types';
import type { DictionaryEntry, Mora } from '../lib/types';
import { m3Colors, shapeScale, touchTarget } from '../theme/materialTheme';

interface Props {
  open: boolean;
  offline: boolean;
  speakerUuid: string;
  styleId: number;
  onClose: () => void;
  onNotify: (msg: string, error?: boolean) => void;
  onDictionaryChanged?: () => void;
}

const LANE_H = 64;

const normalizePreviewYomi = (yomi: string): string => katakanaToHiragana(yomi.trim());

export const DictionaryDialog: React.FC<Props> = React.memo(
  ({ open, offline, speakerUuid, styleId, onClose, onNotify, onDictionaryChanged }) => {
    const [loading, setLoading] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [entries, setEntries] = useState<DictionaryEntry[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [query, setQuery] = useState('');

    // 編集フォーム状態
    const [editing, setEditing] = useState(false);
    const [editingUuid, setEditingUuid] = useState<string | undefined>(undefined);
    const [word, setWord] = useState('');
    const [yomi, setYomi] = useState('');
    const [moras, setMoras] = useState<Mora[]>([]);
    const [accent, setAccent] = useState(0);
    const [estimating, setEstimating] = useState(false);
    const [estimateError, setEstimateError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    // 削除確認
    const [deleteTarget, setDeleteTarget] = useState<DictionaryEntry | null>(null);
    const [deleting, setDeleting] = useState(false);

    // 試聴再生
    const [previewBusy, setPreviewBusy] = useState(false);
    const [previewPlaying, setPreviewPlaying] = useState(false);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const audioUrlRef = useRef<string | null>(null);
    const unlockedRef = useRef(false);
    const skipEstimateYomiRef = useRef<string | null>(null);
    const previewTokenRef = useRef(0);

    const stopPreview = useCallback(() => {
      previewTokenRef.current++;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.onended = null;
        audioRef.current.onpause = null;
        audioRef.current.onerror = null;
      }
      setPreviewPlaying(false);
    }, []);

    const cleanupAudio = useCallback(() => {
      stopPreview();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    }, [stopPreview]);

    useEffect(() => {
      const el = new Audio();
      audioRef.current = el;
      return () => {
        cleanupAudio();
        el.src = '';
        audioRef.current = null;
      };
    }, [cleanupAudio]);

    useEffect(() => {
      if (!open) {
        cleanupAudio();
        skipEstimateYomiRef.current = null;
        setEditing(false);
        setDeleteTarget(null);
        return;
      }
      setError(null);
      setLoading(true);
      setQuery('');
      const controller = new AbortController();
      fetchDictionary(controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setEntries(res.entries);
        })
        .catch((e: unknown) => {
          if (!controller.signal.aborted) {
            setError(e instanceof Error ? e.message : '辞書を読み込めませんでした');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
      return () => controller.abort();
    }, [open, cleanupAudio]);

    // 読み入力からモーラ列を推定（末尾に「が」を付けて本家COEIROINKと同じ形で扱う）
    useEffect(() => {
      if (!open || !editing) return;
      const trimmed = yomi.trim();
      if (!trimmed) {
        setMoras([]);
        setAccent(0);
        setEstimateError(null);
        setEstimating(false);
        return;
      }
      if (skipEstimateYomiRef.current === trimmed) {
        skipEstimateYomiRef.current = null;
        return;
      }
      if (offline) {
        setEstimateError('COEIROINKに接続するとモーラを解析できます');
        return;
      }

      const hira = normalizePreviewYomi(trimmed);
      const controller = new AbortController();
      setEstimating(true);
      setEstimateError(null);

      const timer = setTimeout(async () => {
        try {
          const result = await estimateFromKana(`${hira}が`, controller.signal);
          if (controller.signal.aborted) return;
          if (result.length < 2) {
            setMoras([]);
            setEstimateError('ひらがな・カタカナで入力してください');
            return;
          }
          const initialAccent = detectAccentIndex(result);
          setAccent(initialAccent);
          setMoras(applyAccentPattern(result, initialAccent));
        } catch (e: unknown) {
          if (controller.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
          setMoras([]);
          setEstimateError('読みを解析できませんでした');
        } finally {
          if (!controller.signal.aborted) setEstimating(false);
        }
      }, 350);

      return () => {
        controller.abort();
        clearTimeout(timer);
      };
      // accent を依存に入れるとアクセント選択のたびに再解析が走るため除外する
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, editing, yomi, offline]);

    const filteredEntries = useMemo(() => {
      const q = query.trim().toLowerCase();
      if (!q) return entries;
      return entries.filter((e) => e.word.toLowerCase().includes(q) || e.yomi.toLowerCase().includes(q));
    }, [entries, query]);

    const startCreate = useCallback(() => {
      cleanupAudio();
      skipEstimateYomiRef.current = null;
      setEditingUuid(undefined);
      setWord('');
      setYomi('');
      setMoras([]);
      setAccent(0);
      setEstimateError(null);
      setError(null);
      setEditing(true);
    }, [cleanupAudio]);

    const startEdit = useCallback(
      (entry: DictionaryEntry) => {
        cleanupAudio();
        setEditingUuid(entry.uuid);
        setWord(entry.word);
        setYomi(entry.yomi);
        setAccent(entry.accent);
        setEstimateError(null);
        setError(null);
        if (entry.moras && entry.moras.length >= 2) {
          skipEstimateYomiRef.current = entry.yomi.trim();
          setMoras(applyAccentPattern(entry.moras, entry.accent));
        } else {
          skipEstimateYomiRef.current = null;
          setMoras([]);
        }
        setEditing(true);
      },
      [cleanupAudio],
    );

    const backToList = useCallback(() => {
      cleanupAudio();
      setEditing(false);
      setError(null);
      setEstimateError(null);
    }, [cleanupAudio]);

    const handleSelectAccent = useCallback((idx: number) => {
      setAccent(idx);
      setMoras((prev) => applyAccentPattern(prev, idx));
    }, []);

    const handlePreview = useCallback(async () => {
      if (previewPlaying) {
        stopPreview();
        return;
      }
      if (offline || !speakerUuid || moras.length < 2 || previewBusy) return;

      const el = audioRef.current;
      if (el && !unlockedRef.current) {
        unlockedRef.current = true;
        el.src = silentWavUrl();
        el.play().catch(() => {});
      }

      const token = ++previewTokenRef.current;
      setPreviewBusy(true);
      setError(null);
      try {
        // 本家COEIROINKと同様、末尾に「が」を付けたモーラ列をそのまま試聴する
        const previewText = moras.map((m) => m.hira).join('');
        const payload = {
          speakerUuid,
          styleId,
          text: previewText,
          speedScale: DEFAULT_PARAMS.speedScale,
          pitchScale: DEFAULT_PARAMS.pitchScale,
          intonationScale: DEFAULT_PARAMS.intonationScale,
          volumeScale: DEFAULT_PARAMS.volumeScale,
          prePhonemeLength: DEFAULT_PARAMS.prePhonemeLength,
          postPhonemeLength: DEFAULT_PARAMS.postPhonemeLength,
          outputSamplingRate: DEFAULT_PARAMS.outputSamplingRate,
          prosodyDetail: [moras.map(({ phoneme, hira, accent: a }) => ({ phoneme, hira, accent: a }))],
        };
        const blob = await synthesizeFromPayload(payload);
        if (token !== previewTokenRef.current) return;
        if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;

        const player = audioRef.current;
        if (!player) return;
        player.onended = () => setPreviewPlaying(false);
        player.onpause = () => setPreviewPlaying(false);
        player.onerror = () => setPreviewPlaying(false);
        player.src = url;
        setPreviewPlaying(true);
        await player.play();
      } catch {
        if (token === previewTokenRef.current) {
          setPreviewPlaying(false);
          setError('試聴の音声合成に失敗しました');
        }
      } finally {
        if (token === previewTokenRef.current) {
          setPreviewBusy(false);
        }
      }
    }, [previewPlaying, stopPreview, offline, speakerUuid, moras, previewBusy, styleId]);

    const handleSaveWord = async () => {
      if (saving || estimating) return;
      const trimmedWord = word.trim();
      const trimmedYomi = yomi.trim();
      if (!trimmedWord) {
        setError('単語を入力してください');
        return;
      }
      if (!trimmedYomi || moras.length < 2) {
        setError('読みを入力し、モーラ解析を完了してください');
        return;
      }

      setSaving(true);
      setError(null);
      try {
        const res = await saveDictionaryWord({
          uuid: editingUuid,
          word: trimmedWord,
          yomi: hiraganaToKatakana(trimmedYomi),
          accent,
          numMoras: moras.length,
          moras,
        });
        setEntries(res.entries);
        cleanupAudio();
        setEditing(false);
        onDictionaryChanged?.();
        if (res.synced) {
          onNotify(editingUuid ? '辞書を更新しました' : '辞書に追加しました');
        } else {
          onNotify('保存しましたがCOEIROINKへの反映に失敗しました', true);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : '辞書を保存できませんでした');
      } finally {
        setSaving(false);
      }
    };

    const handleConfirmDelete = async () => {
      if (!deleteTarget || deleting) return;
      setDeleting(true);
      setError(null);
      try {
        const res = await deleteDictionaryWord(deleteTarget.uuid);
        setEntries(res.entries);
        setDeleteTarget(null);
        onDictionaryChanged?.();
        if (res.synced) {
          onNotify('辞書から削除しました');
        } else {
          onNotify('削除しましたがCOEIROINKへの反映に失敗しました', true);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : '辞書から削除できませんでした');
      } finally {
        setDeleting(false);
      }
    };

    const handleSync = async () => {
      if (syncing || offline) return;
      setSyncing(true);
      setError(null);
      try {
        const res = await syncDictionary();
        setEntries(res.entries);
        if (res.synced) {
          onDictionaryChanged?.();
          onNotify('COEIROINKへ辞書を反映しました');
        } else {
          setError(res.syncError || 'COEIROINKへの反映に失敗しました');
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'COEIROINKへの反映に失敗しました');
      } finally {
        setSyncing(false);
      }
    };

    return (
      <>
        <Dialog
          open={open}
          onClose={saving || deleting ? undefined : onClose}
          maxWidth="sm"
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
          <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {editing ? (
              <IconButton aria-label="一覧に戻る" onClick={backToList} disabled={saving} sx={{ ml: -1 }}>
                <ArrowBackIcon />
              </IconButton>
            ) : (
              <MenuBookIcon sx={{ color: m3Colors.primary }} />
            )}
            <Typography variant="titleLarge" component="span" sx={{ flex: 1 }}>
              {editing ? (editingUuid ? '単語を編集' : '単語を追加') : '辞書'}
            </Typography>
            {!editing && (
              <>
                <Tooltip title="COEIROINKへ反映">
                  <span>
                    <IconButton
                      aria-label="COEIROINKへ反映"
                      onClick={handleSync}
                      disabled={offline || syncing || loading}
                    >
                      {syncing ? <CircularProgress size={20} /> : <SyncIcon />}
                    </IconButton>
                  </span>
                </Tooltip>
                <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={startCreate}>
                  追加
                </Button>
              </>
            )}
          </DialogTitle>

          <DialogContent sx={{ py: 1 }}>
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              {error && <Alert severity="error">{error}</Alert>}

              {editing ? (
                <>
                  <TextField
                    label="単語"
                    size="small"
                    fullWidth
                    value={word}
                    onChange={(e) => setWord(e.target.value)}
                    placeholder="COEIROINK"
                  />

                  <TextField
                    label="読み"
                    size="small"
                    fullWidth
                    value={yomi}
                    onChange={(e) => setYomi(e.target.value)}
                    placeholder="こえいろいんく"
                    error={Boolean(estimateError)}
                    helperText={estimateError ?? undefined}
                    slotProps={{ htmlInput: { lang: 'ja' } }}
                  />

                  <Card variant="outlined" sx={{ p: 1.5, minWidth: 0, maxWidth: '100%' }}>
                    <Stack spacing={1}>
                      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                        <Typography variant="labelLarge" sx={{ color: m3Colors.onSurfaceVariant }}>
                          アクセント
                        </Typography>
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={
                            previewBusy ? (
                              <CircularProgress size={16} />
                            ) : previewPlaying ? (
                              <StopIcon fontSize="small" />
                            ) : (
                              <PlayArrowIcon fontSize="small" />
                            )
                          }
                          disabled={offline || !speakerUuid || moras.length < 2 || estimating || previewBusy}
                          onClick={handlePreview}
                        >
                          {previewPlaying ? '停止' : '試聴'}
                        </Button>
                      </Stack>

                      {estimating ? (
                        <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                          <CircularProgress size={24} aria-label="解析中" />
                        </Box>
                      ) : moras.length < 2 ? (
                        <Box sx={{ py: 2, textAlign: 'center', color: m3Colors.onSurfaceVariant }}>
                          <Typography variant="bodyMedium">読みを入力してください</Typography>
                        </Box>
                      ) : (
                        <Box
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            flexWrap: 'nowrap',
                            overflowX: 'auto',
                            WebkitOverflowScrolling: 'touch',
                            maxWidth: '100%',
                            py: 1,
                            gap: 0.5,
                          }}
                        >
                          {moras.map((m, idx) => {
                            const high = m.accent === 1;
                            const isTrailingGa = idx === moras.length - 1;
                            return (
                              <Box
                                key={`${idx}-${m.hira}`}
                                sx={{
                                  height: LANE_H,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  justifyContent: high ? 'flex-start' : 'flex-end',
                                  alignItems: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <Button
                                  variant={high ? 'contained' : 'outlined'}
                                  aria-pressed={accent === idx}
                                  aria-label={`${m.hira}${isTrailingGa ? '（平板）' : ''} ${high ? '高' : '低'}`}
                                  onClick={() => handleSelectAccent(idx)}
                                  sx={{
                                    minWidth: 36,
                                    minHeight: 36,
                                    width: 36,
                                    height: 36,
                                    p: 0,
                                    typography: 'labelLarge',
                                    opacity: isTrailingGa ? 0.72 : 1,
                                    ...touchTarget(36, 48),
                                  }}
                                >
                                  {m.hira}
                                </Button>
                              </Box>
                            );
                          })}
                        </Box>
                      )}
                    </Stack>
                  </Card>
                </>
              ) : (
                <>
                  {entries.length > 0 && (
                    <TextField
                      size="small"
                      fullWidth
                      placeholder="検索"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      slotProps={{
                        input: {
                          startAdornment: (
                            <InputAdornment position="start">
                              <SearchIcon fontSize="small" />
                            </InputAdornment>
                          ),
                        },
                      }}
                    />
                  )}

                  {loading ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                      <CircularProgress size={28} aria-label="読み込み中" />
                    </Box>
                  ) : filteredEntries.length === 0 ? (
                    <Box sx={{ py: 4, textAlign: 'center', color: m3Colors.onSurfaceVariant }}>
                      <Typography variant="bodyMedium">
                        {entries.length === 0 ? '登録された単語はありません' : '一致する単語はありません'}
                      </Typography>
                    </Box>
                  ) : (
                    <Card
                      sx={{
                        p: 0.5,
                        backgroundColor: m3Colors.surfaceContainerLow,
                        maxHeight: '50dvh',
                        overflowY: 'auto',
                      }}
                    >
                      <Stack spacing={0.5}>
                        {filteredEntries.map((entry) => (
                          <Box
                            key={entry.uuid}
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1,
                              px: 1.25,
                              py: 0.75,
                              borderRadius: `${shapeScale.medium}px`,
                              backgroundColor: m3Colors.surfaceContainer,
                              minWidth: 0,
                            }}
                          >
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography
                                variant="bodyMedium"
                                sx={{
                                  color: m3Colors.onSurface,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {entry.word}
                              </Typography>
                              <Typography
                                variant="labelMedium"
                                sx={{
                                  color: m3Colors.onSurfaceVariant,
                                  display: 'block',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {entry.yomi}
                              </Typography>
                            </Box>
                            <Tooltip title="編集">
                              <IconButton
                                size="small"
                                aria-label={`${entry.word}を編集`}
                                onClick={() => startEdit(entry)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="削除">
                              <IconButton
                                size="small"
                                aria-label={`${entry.word}を削除`}
                                onClick={() => setDeleteTarget(entry)}
                              >
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        ))}
                      </Stack>
                    </Card>
                  )}
                </>
              )}
            </Stack>
          </DialogContent>

          <DialogActions sx={{ px: 2, pb: 1 }}>
            {editing ? (
              <>
                <Button onClick={backToList} disabled={saving}>
                  キャンセル
                </Button>
                <Button
                  variant="contained"
                  onClick={handleSaveWord}
                  disabled={saving || estimating || !word.trim() || moras.length < 2}
                >
                  {saving ? <CircularProgress size={20} /> : '保存'}
                </Button>
              </>
            ) : (
              <Button variant="contained" onClick={onClose}>
                閉じる
              </Button>
            )}
          </DialogActions>
        </Dialog>

        <Dialog
          open={Boolean(deleteTarget)}
          onClose={deleting ? undefined : () => setDeleteTarget(null)}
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
          <DialogTitle>単語を削除しますか</DialogTitle>
          <DialogContent>
            <Typography variant="bodyMedium" sx={{ color: m3Colors.onSurfaceVariant }}>
              {deleteTarget ? `「${deleteTarget.word}」を辞書から削除します。` : ''}
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 2, pb: 1 }}>
            <Button onClick={() => setDeleteTarget(null)} disabled={deleting}>
              キャンセル
            </Button>
            <Button variant="contained" onClick={handleConfirmDelete} disabled={deleting}>
              削除する
            </Button>
          </DialogActions>
        </Dialog>
      </>
    );
  },
);
DictionaryDialog.displayName = 'DictionaryDialog';

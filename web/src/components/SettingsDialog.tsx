import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  keyframes,
  useColorScheme,
} from '@mui/material';
import SettingsIcon from '@mui/icons-material/Settings';
import PaletteIcon from '@mui/icons-material/Palette';
import TuneIcon from '@mui/icons-material/Tune';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutline';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import StarIcon from '@mui/icons-material/Star';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import { fetchServerConfig, pickCoeiroinkFolder, saveServerConfig } from '../lib/api';
import type { ServerConfig } from '../lib/api';
import type { SpeakerItem, StyleItem } from '../lib/types';
import { StyleAvatar } from './CharacterPicker';
import { usePointerReorder } from '../hooks/usePointerReorder';
import { m3Colors, shapeScale, stateLayer } from '../theme/materialTheme';

const APP_VERSION = '1.0.1';
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const MARQUEE_GAP_PX = 32;
const MARQUEE_SPEED_PX_PER_SEC = 32;
const marqueeScroll = keyframes`
  0%, 15% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
`;

interface MarqueeTextProps {
  measureKey: string;
  children: React.ReactNode;
  color?: string;
}

// 領域に収まらないときだけ先頭で一拍置いてからシームレスにループスクロールする
const MarqueeText: React.FC<MarqueeTextProps> = React.memo(({ measureKey, children, color }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [scrollDistance, setScrollDistance] = useState(0);

  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    const text = textRef.current;
    if (!container || !text) return;

    const measure = () => {
      const overflow = text.scrollWidth - container.clientWidth;
      setScrollDistance(overflow > 1 ? text.scrollWidth + MARQUEE_GAP_PX : 0);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    ro.observe(text);
    return () => ro.disconnect();
  }, [measureKey]);

  const overflowing = scrollDistance > 0;
  const moveDuration = overflowing ? scrollDistance / MARQUEE_SPEED_PX_PER_SEC : 0;
  const totalDuration = overflowing ? Math.max(4, moveDuration / 0.85) : 0;

  return (
    <Typography
      variant="bodyMedium"
      component="div"
      ref={containerRef}
      sx={{
        flex: 1,
        minWidth: 0,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        color,
      }}
    >
      <Box
        component="span"
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          whiteSpace: 'nowrap',
          ...(overflowing
            ? {
                gap: `${MARQUEE_GAP_PX}px`,
                pr: `${MARQUEE_GAP_PX}px`,
                animation: `${marqueeScroll} ${totalDuration.toFixed(2)}s linear infinite`,
                willChange: 'transform',
                '@media (prefers-reduced-motion: reduce)': {
                  animation: 'none',
                  display: 'block',
                  gap: 0,
                  pr: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                },
              }
            : {}),
        }}
      >
        <Box component="span" ref={textRef} sx={{ display: 'inline-block' }}>
          {children}
        </Box>
        {overflowing && (
          <Box
            component="span"
            aria-hidden
            sx={{
              display: 'inline-block',
              '@media (prefers-reduced-motion: reduce)': { display: 'none' },
            }}
          >
            {children}
          </Box>
        )}
      </Box>
    </Typography>
  );
});
MarqueeText.displayName = 'MarqueeText';

const speakerRowKey = (speakerUuid: string) => `speaker:${speakerUuid}`;
const styleRowKey = (speakerUuid: string, styleId: number) => `style:${speakerUuid}:${styleId}`;

interface Props {
  open: boolean;
  speakers: SpeakerItem[];
  offline: boolean;
  onClose: () => void;
  onSaved: (saved: ServerConfig, urlChanged: boolean) => void;
}

const reorderList = <T,>(list: T[], fromIndex: number, toIndex: number): T[] => {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= list.length || toIndex >= list.length) {
    return list;
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
};

interface StyleReorderListProps {
  speaker: SpeakerItem;
  offline: boolean;
  onReorderStyle: (speakerUuid: string, fromIndex: number, toIndex: number) => void;
  onMoveStyleWithScroll: (speakerUuid: string, styleId: number, fromIndex: number, toIndex: number) => void;
  onSetDefaultStyle: (speakerUuid: string, styleId: number) => void;
  onRegisterRowEl: (key: string, el: HTMLElement | null) => void;
}

const StyleReorderList: React.FC<StyleReorderListProps> = React.memo(
  ({ speaker, offline, onReorderStyle, onMoveStyleWithScroll, onSetDefaultStyle, onRegisterRowEl }) => {
    const handleReorder = useCallback(
      (from: number, to: number) => onReorderStyle(speaker.speakerUuid, from, to),
      [onReorderStyle, speaker.speakerUuid],
    );
    const { draggingIndex, overIndex, setItemRef, getHandleProps } = usePointerReorder(
      speaker.styles.length,
      handleReorder,
    );

    return (
      <Stack spacing={0.5} sx={{ pl: { xs: 1.5, sm: 3 }, pr: 0.5, pt: 0.5, pb: 0.75 }}>
        {speaker.styles.map((st: StyleItem, idx: number) => {
          const isDefault = idx === 0;
          const isDragging = draggingIndex === idx;
          const dropIndicator =
            draggingIndex !== null && overIndex === idx && draggingIndex !== idx
              ? draggingIndex < idx
                ? 'below'
                : 'above'
              : null;
          const rowKey = styleRowKey(speaker.speakerUuid, st.styleId);
          return (
            <Box
              key={st.styleId}
              ref={(el: HTMLElement | null) => {
                setItemRef(idx)(el);
                onRegisterRowEl(rowKey, el);
              }}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.75,
                px: 0.75,
                py: 0.5,
                borderRadius: `${shapeScale.medium}px`,
                backgroundColor: isDragging
                  ? m3Colors.primaryContainer
                  : isDefault
                    ? m3Colors.secondaryContainer
                    : m3Colors.surfaceContainer,
                color: isDefault ? m3Colors.onSecondaryContainer : m3Colors.onSurface,
                opacity: isDragging ? 0.75 : 1,
                boxShadow:
                  dropIndicator === 'above'
                    ? `inset 0 2px 0 0 ${m3Colors.primary}`
                    : dropIndicator === 'below'
                      ? `inset 0 -2px 0 0 ${m3Colors.primary}`
                      : 'none',
              }}
            >
              <Box
                {...getHandleProps(idx)}
                aria-label="スタイルをドラッグして並び替え"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 24,
                  height: 32,
                  flexShrink: 0,
                  color: m3Colors.onSurfaceVariant,
                  cursor: isDragging ? 'grabbing' : 'grab',
                  touchAction: 'none',
                  userSelect: 'none',
                }}
              >
                <DragIndicatorIcon fontSize="small" />
              </Box>
              <StyleAvatar speaker={speaker} styleId={st.styleId} offline={offline} size={28} />
              <MarqueeText measureKey={st.styleName}>{st.styleName}</MarqueeText>
              {isDefault ? (
                <Tooltip title="既定">
                  <Box
                    component="span"
                    role="img"
                    aria-label={`${st.styleName}は既定`}
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      p: '5px',
                      flexShrink: 0,
                      color: m3Colors.onSecondaryContainer,
                    }}
                  >
                    <StarIcon fontSize="small" />
                  </Box>
                </Tooltip>
              ) : (
                <Tooltip title="デフォルトにする">
                  <IconButton
                    size="small"
                    aria-label={`${st.styleName}をデフォルトにする`}
                    onClick={() => onSetDefaultStyle(speaker.speakerUuid, st.styleId)}
                  >
                    <StarBorderIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
              <IconButton
                size="small"
                aria-label={`${st.styleName}を下へ`}
                disabled={idx === speaker.styles.length - 1}
                onClick={() => onMoveStyleWithScroll(speaker.speakerUuid, st.styleId, idx, idx + 1)}
              >
                <ArrowDownwardIcon fontSize="small" />
              </IconButton>
              <IconButton
                size="small"
                aria-label={`${st.styleName}を上へ`}
                disabled={idx === 0}
                onClick={() => onMoveStyleWithScroll(speaker.speakerUuid, st.styleId, idx, idx - 1)}
              >
                <ArrowUpwardIcon fontSize="small" />
              </IconButton>
            </Box>
          );
        })}
      </Stack>
    );
  },
);
StyleReorderList.displayName = 'StyleReorderList';

export const SettingsDialog: React.FC<Props> = React.memo(({ open, speakers, offline, onClose, onSaved }) => {
  const { mode, setMode } = useColorScheme();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedUrl, setLoadedUrl] = useState('');
  const [port, setPort] = useState('8000');
  const [mdnsHost, setMdnsHost] = useState('coeiroink');
  const [mdnsConflict, setMdnsConflict] = useState(false);
  const [mdnsConflictIp, setMdnsConflictIp] = useState('');
  const [mdnsError, setMdnsError] = useState('');
  const [coeiroinkUrl, setCoeiroinkUrl] = useState('http://127.0.0.1:50032');
  const [coeiroinkPath, setCoeiroinkPath] = useState('');
  const [autoLaunch, setAutoLaunch] = useState(false);
  const [allowRemoteShutdown, setAllowRemoteShutdown] = useState(true);
  const [portEnvOverride, setPortEnvOverride] = useState(false);
  const [mdnsHostEnvOverride, setMdnsHostEnvOverride] = useState(false);
  const [urlEnvOverride, setUrlEnvOverride] = useState(false);
  const [canPickFolder, setCanPickFolder] = useState(false);
  const [pickingFolder, setPickingFolder] = useState(false);

  const [orderedSpeakers, setOrderedSpeakers] = useState<SpeakerItem[]>([]);
  const [expandedUuids, setExpandedUuids] = useState<Set<string>>(() => new Set());
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const rowElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const pendingScrollRef = useRef<{ key: string; prevTop: number; mode: 'follow' | 'ensureVisible' } | null>(null);

  const registerRowEl = useCallback((key: string, el: HTMLElement | null) => {
    if (el) {
      rowElsRef.current.set(key, el);
    } else {
      rowElsRef.current.delete(key);
    }
  }, []);

  // 上下ボタンで並び替えた直後に、同じ行がポインタ位置に留まるよう同期スクロールする
  useIsomorphicLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending) return;
    pendingScrollRef.current = null;

    const container = listContainerRef.current;
    const el = rowElsRef.current.get(pending.key);
    if (!container || !el) return;

    if (pending.mode === 'follow') {
      const nextTop = el.getBoundingClientRect().top;
      const delta = nextTop - pending.prevTop;
      if (delta !== 0) {
        container.scrollTop += delta;
      }
    }

    const padding = 4;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    if (elRect.top < containerRect.top + padding) {
      container.scrollTop -= containerRect.top + padding - elRect.top;
    } else if (elRect.bottom > containerRect.bottom - padding) {
      container.scrollTop += elRect.bottom - (containerRect.bottom - padding);
    }
  }, [orderedSpeakers]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLoading(true);
    setExpandedUuids(new Set());
    setOrderedSpeakers(speakers.map((s) => ({ ...s, styles: [...s.styles] })));

    const controller = new AbortController();
    fetchServerConfig(controller.signal)
      .then((cfg) => {
        if (controller.signal.aborted) return;
        setPort(String(cfg.port));
        setMdnsHost(cfg.mdnsHost || 'coeiroink');
        setMdnsConflict(Boolean(cfg.mdnsConflict));
        setMdnsConflictIp(cfg.mdnsConflictIp || '');
        setMdnsError(cfg.mdnsError || '');
        setCoeiroinkUrl(cfg.coeiroinkUrl);
        setLoadedUrl(cfg.coeiroinkUrl);
        setCoeiroinkPath(cfg.coeiroinkPath);
        setAutoLaunch(cfg.autoLaunchCoeiroink);
        setAllowRemoteShutdown(cfg.allowRemoteShutdown ?? true);
        setPortEnvOverride(cfg.portEnvOverride);
        setMdnsHostEnvOverride(cfg.mdnsHostEnvOverride);
        setUrlEnvOverride(cfg.urlEnvOverride);
        setCanPickFolder(Boolean(cfg.canPickFolder));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('config.jsonを読み込めませんでした');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, speakers]);

  const handleReorderSpeaker = useCallback((fromIndex: number, toIndex: number) => {
    setOrderedSpeakers((prev) => reorderList(prev, fromIndex, toIndex));
  }, []);

  const handleMoveSpeakerWithScroll = useCallback(
    (speakerUuid: string, fromIndex: number, toIndex: number) => {
      const key = speakerRowKey(speakerUuid);
      const el = rowElsRef.current.get(key);
      if (el) {
        pendingScrollRef.current = { key, prevTop: el.getBoundingClientRect().top, mode: 'follow' };
      }
      handleReorderSpeaker(fromIndex, toIndex);
    },
    [handleReorderSpeaker],
  );

  const handleReorderStyle = useCallback((speakerUuid: string, fromIndex: number, toIndex: number) => {
    setOrderedSpeakers((prev) =>
      prev.map((spk) =>
        spk.speakerUuid === speakerUuid ? { ...spk, styles: reorderList(spk.styles, fromIndex, toIndex) } : spk,
      ),
    );
  }, []);

  const handleMoveStyleWithScroll = useCallback(
    (speakerUuid: string, styleId: number, fromIndex: number, toIndex: number) => {
      const key = styleRowKey(speakerUuid, styleId);
      const el = rowElsRef.current.get(key);
      if (el) {
        pendingScrollRef.current = { key, prevTop: el.getBoundingClientRect().top, mode: 'follow' };
      }
      handleReorderStyle(speakerUuid, fromIndex, toIndex);
    },
    [handleReorderStyle],
  );

  const handleSetDefaultStyle = useCallback((speakerUuid: string, styleId: number) => {
    const key = styleRowKey(speakerUuid, styleId);
    const el = rowElsRef.current.get(key);
    if (el) {
      pendingScrollRef.current = { key, prevTop: el.getBoundingClientRect().top, mode: 'ensureVisible' };
    }
    setOrderedSpeakers((prev) =>
      prev.map((spk) => {
        if (spk.speakerUuid !== speakerUuid) return spk;
        const idx = spk.styles.findIndex((st) => st.styleId === styleId);
        if (idx <= 0) return spk;
        return { ...spk, styles: reorderList(spk.styles, idx, 0) };
      }),
    );
  }, []);

  const toggleExpand = useCallback((speakerUuid: string) => {
    setExpandedUuids((prev) => {
      const next = new Set(prev);
      if (next.has(speakerUuid)) {
        next.delete(speakerUuid);
      } else {
        next.add(speakerUuid);
      }
      return next;
    });
  }, []);

  const { draggingIndex, overIndex, setItemRef, getHandleProps, isRecentHandleInteraction } = usePointerReorder(
    orderedSpeakers.length,
    handleReorderSpeaker,
  );

  const handlePickFolder = async () => {
    if (pickingFolder) return;
    setError(null);
    setPickingFolder(true);
    try {
      const res = await pickCoeiroinkFolder(coeiroinkPath.trim());
      if (!res.cancelled && res.path) {
        setCoeiroinkPath(res.path);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'フォルダを選択できませんでした');
    } finally {
      setPickingFolder(false);
    }
  };

  const handleSave = async () => {
    if (saving || pickingFolder) return;
    setError(null);
    setSaving(true);
    try {
      const speakerOrder = orderedSpeakers.map((s) => s.speakerUuid);
      const styleOrders: Record<string, number[]> = {};
      for (const spk of orderedSpeakers) {
        if (spk.styles.length > 0) {
          styleOrders[spk.speakerUuid] = spk.styles.map((st) => st.styleId);
        }
      }
      const payload = {
        port: port.trim(),
        mdnsHost: mdnsHost.trim(),
        coeiroinkUrl: coeiroinkUrl.trim(),
        coeiroinkPath: coeiroinkPath.trim(),
        autoLaunchCoeiroink: autoLaunch,
        allowRemoteShutdown,
        ...(orderedSpeakers.length > 0 ? { speakerOrder, styleOrders } : {}),
      };
      const saved = await saveServerConfig(payload);
      const urlChanged = saved.coeiroinkUrl !== loadedUrl;
      onSaved(saved, urlChanged);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : '設定を保存できませんでした');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={saving || pickingFolder ? undefined : onClose}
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
        <SettingsIcon sx={{ color: m3Colors.primary }} />
        <Typography variant="titleLarge" component="span" sx={{ flex: 1 }}>
          設定
        </Typography>
        <Typography variant="labelMedium" sx={{ color: m3Colors.onSurfaceVariant }}>
          v{APP_VERSION}
        </Typography>
      </DialogTitle>

      <DialogContent sx={{ py: 1 }}>
        <Stack spacing={2.5} sx={{ pt: 0.5 }}>
          <Stack spacing={1}>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: m3Colors.onSurfaceVariant }}>
              <PaletteIcon fontSize="small" />
              <Typography variant="labelLarge" component="h3">
                テーマ
              </Typography>
            </Stack>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={mode ?? 'system'}
              onChange={(_, v) => v && setMode(v)}
              aria-label="テーマ"
              sx={{ width: '100%', '& .MuiToggleButton-root': { flex: '1 1 auto', whiteSpace: 'nowrap' } }}
            >
              <ToggleButton value="light">ライト</ToggleButton>
              <ToggleButton value="dark">ダーク</ToggleButton>
              <ToggleButton value="system">デバイスに基づく</ToggleButton>
            </ToggleButtonGroup>
          </Stack>

          <Divider />

          <Stack spacing={1}>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: m3Colors.onSurfaceVariant }}>
              <PeopleOutlineIcon fontSize="small" />
              <Typography variant="labelLarge" component="h3">
                キャラクターとスタイル
              </Typography>
            </Stack>

            {orderedSpeakers.length === 0 ? (
              <Typography variant="bodyMedium" sx={{ color: m3Colors.onSurfaceVariant, py: 1 }}>
                COEIROINKに接続すると並び替えできます
              </Typography>
            ) : (
              <Card
                ref={listContainerRef}
                sx={{
                  p: 0.5,
                  backgroundColor: m3Colors.surfaceContainerLow,
                  maxHeight: 300,
                  overflowY: 'auto',
                }}
              >
                <Stack spacing={0.5}>
                  {orderedSpeakers.map((spk, idx) => {
                    const defaultStyle = spk.styles[0];
                    const expanded = expandedUuids.has(spk.speakerUuid);
                    const isDragging = draggingIndex === idx;
                    const dropIndicator =
                      draggingIndex !== null && overIndex === idx && draggingIndex !== idx
                        ? draggingIndex < idx
                          ? 'below'
                          : 'above'
                        : null;
                    const headerKey = speakerRowKey(spk.speakerUuid);
                    return (
                      <Box
                        key={spk.speakerUuid}
                        ref={setItemRef(idx)}
                        sx={{
                          borderRadius: `${shapeScale.medium}px`,
                          backgroundColor: isDragging ? m3Colors.primaryContainer : 'transparent',
                          opacity: isDragging ? 0.75 : 1,
                          boxShadow:
                            dropIndicator === 'above'
                              ? `inset 0 2px 0 0 ${m3Colors.primary}`
                              : dropIndicator === 'below'
                                ? `inset 0 -2px 0 0 ${m3Colors.primary}`
                                : 'none',
                        }}
                      >
                        <Box
                          ref={(el: HTMLElement | null) => registerRowEl(headerKey, el)}
                          onClick={(e) => {
                            if (isRecentHandleInteraction()) return;
                            if ((e.target as HTMLElement).closest('[data-reorder-handle="true"]')) return;
                            toggleExpand(spk.speakerUuid);
                          }}
                          sx={{
                            ...stateLayer,
                            position: 'relative',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 0.75,
                            px: 0.5,
                            py: 0.5,
                            borderRadius: `${shapeScale.medium}px`,
                            color: m3Colors.onSurface,
                            backgroundColor: expanded ? m3Colors.surfaceContainer : 'transparent',
                            cursor: 'pointer',
                            userSelect: 'none',
                          }}
                        >
                          <Box
                            {...getHandleProps(idx)}
                            aria-label={`${spk.speakerName}をドラッグして並び替え`}
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 28,
                              height: 36,
                              flexShrink: 0,
                              color: m3Colors.onSurfaceVariant,
                              cursor: isDragging ? 'grabbing' : 'grab',
                              touchAction: 'none',
                              userSelect: 'none',
                            }}
                          >
                            <DragIndicatorIcon fontSize="small" />
                          </Box>
                          <StyleAvatar
                            speaker={spk}
                            styleId={defaultStyle?.styleId ?? 0}
                            offline={offline}
                            size={34}
                          />
                          <MarqueeText
                            measureKey={defaultStyle ? `${spk.speakerName} - ${defaultStyle.styleName}` : spk.speakerName}
                            color={m3Colors.onSurface}
                          >
                            {spk.speakerName}
                            {defaultStyle ? (
                              <Box component="span" sx={{ color: m3Colors.onSurfaceVariant }}>
                                {` - ${defaultStyle.styleName}`}
                              </Box>
                            ) : null}
                          </MarqueeText>
                          {/* 無効化した上下ボタンへの連打が親の展開クリックに貫通しないよう遮断する */}
                          <Box
                            onClick={(e) => e.stopPropagation()}
                            sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}
                          >
                            <IconButton
                              size="small"
                              aria-label={`${spk.speakerName}を下へ`}
                              disabled={idx === orderedSpeakers.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveSpeakerWithScroll(spk.speakerUuid, idx, idx + 1);
                              }}
                            >
                              <ArrowDownwardIcon fontSize="small" />
                            </IconButton>
                            <IconButton
                              size="small"
                              aria-label={`${spk.speakerName}を上へ`}
                              disabled={idx === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveSpeakerWithScroll(spk.speakerUuid, idx, idx - 1);
                              }}
                            >
                              <ArrowUpwardIcon fontSize="small" />
                            </IconButton>
                          </Box>
                          <IconButton
                            size="small"
                            aria-label={`${spk.speakerName}のスタイルを展開`}
                            aria-expanded={expanded}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpand(spk.speakerUuid);
                            }}
                          >
                            <ExpandMoreIcon
                              fontSize="small"
                              sx={{
                                transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
                                transition: 'transform 150ms',
                              }}
                            />
                          </IconButton>
                        </Box>

                        <Collapse in={expanded} unmountOnExit>
                          <StyleReorderList
                            speaker={spk}
                            offline={offline}
                            onReorderStyle={handleReorderStyle}
                            onMoveStyleWithScroll={handleMoveStyleWithScroll}
                            onSetDefaultStyle={handleSetDefaultStyle}
                            onRegisterRowEl={registerRowEl}
                          />
                        </Collapse>
                      </Box>
                    );
                  })}
                </Stack>
              </Card>
            )}
          </Stack>

          <Divider />

          <Stack spacing={2}>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: m3Colors.onSurfaceVariant }}>
              <TuneIcon fontSize="small" />
              <Typography variant="labelLarge" component="h3">
                config.json
              </Typography>
            </Stack>

            {loading ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
                <CircularProgress size={28} aria-label="読み込み中" />
              </Box>
            ) : (
              <>
                {error && <Alert severity="error">{error}</Alert>}

                <TextField
                  label="ポート番号"
                  size="small"
                  fullWidth
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                  helperText={portEnvOverride ? '環境変数PORTが優先されます' : undefined}
                />

                {mdnsConflict && (
                  <Alert severity="warning">
                    {`${mdnsHost.trim().toLowerCase().replace(/\.local\.?$/, '') || 'coeiroink'}.localは別の端末${mdnsConflictIp ? `(${mdnsConflictIp})` : ''}と競合しています`}
                  </Alert>
                )}

                <TextField
                  label="mDNSホスト名"
                  size="small"
                  fullWidth
                  value={mdnsHost}
                  onChange={(e) => setMdnsHost(e.target.value)}
                  placeholder="coeiroink"
                  helperText={
                    mdnsHostEnvOverride
                      ? '環境変数MDNS_HOSTが優先されます'
                      : mdnsError
                        ? mdnsError
                        : `http://${mdnsHost.trim().toLowerCase().replace(/\.local\.?$/, '') || 'coeiroink'}.local:${port.trim() || '8000'}`
                  }
                />

                <TextField
                  label="COEIROINK URL"
                  size="small"
                  fullWidth
                  value={coeiroinkUrl}
                  onChange={(e) => setCoeiroinkUrl(e.target.value)}
                  placeholder="http://127.0.0.1:50032"
                  helperText={urlEnvOverride ? '環境変数COEIROINK_URLが優先されます' : undefined}
                />

                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <TextField
                    label="COEIROINKのフォルダ"
                    size="small"
                    fullWidth
                    value={coeiroinkPath}
                    onChange={(e) => setCoeiroinkPath(e.target.value)}
                    placeholder="C:\COEIROINK"
                  />
                  {canPickFolder && (
                    <Button
                      variant="outlined"
                      size="medium"
                      onClick={handlePickFolder}
                      disabled={pickingFolder || saving}
                      startIcon={
                        pickingFolder ? (
                          <CircularProgress size={16} color="inherit" />
                        ) : (
                          <FolderOpenIcon fontSize="small" />
                        )
                      }
                      sx={{ flexShrink: 0, whiteSpace: 'nowrap', height: 40 }}
                    >
                      参照
                    </Button>
                  )}
                </Stack>

                <FormControlLabel
                  control={
                    <Switch
                      checked={autoLaunch}
                      onChange={(e) => setAutoLaunch(e.target.checked)}
                    />
                  }
                  label="COEIROINKを同時起動する"
                />

                <FormControlLabel
                  control={
                    <Switch
                      checked={allowRemoteShutdown}
                      onChange={(e) => setAllowRemoteShutdown(e.target.checked)}
                    />
                  }
                  label="別端末からのサーバー終了を許可"
                />
              </>
            )}
          </Stack>
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 2, pb: 1 }}>
        <Button onClick={onClose} disabled={saving || pickingFolder}>
          閉じる
        </Button>
        <Button variant="contained" onClick={handleSave} disabled={loading || saving || pickingFolder}>
          保存
        </Button>
      </DialogActions>
    </Dialog>
  );
});
SettingsDialog.displayName = 'SettingsDialog';

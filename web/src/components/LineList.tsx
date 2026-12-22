import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Box,
  ButtonBase,
  CircularProgress,
  Collapse,
  InputBase,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  Typography,
} from '@mui/material';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import StopIcon from '@mui/icons-material/Stop';
import DownloadIcon from '@mui/icons-material/Download';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import type { Line, SpeakerItem } from '../lib/types';
import { StyleAvatar } from './CharacterPicker';
import { IconAction } from './IconAction';
import { usePointerReorder } from '../hooks/usePointerReorder';
import type { HandlePointerProps } from '../hooks/usePointerReorder';
import { m3Colors, shapeScale, stateLayer } from '../theme/materialTheme';

export interface LineHandlers {
  onSelect: (id: string) => void;
  onChangeText: (id: string, text: string) => void;
  // parts[0] で現在行を置き換え、残りを直後の新しい行にする
  onSplit: (id: string, parts: string[]) => void;
  onRemove: (id: string, focusPrev?: boolean) => void;
  onDuplicate: (id: string) => void;
  onMove: (id: string, delta: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onPlay: (id: string) => void;
  onStop: () => void;
  onDownload: (id: string) => void;
  onAdd: () => void;
}

interface Props extends LineHandlers {
  lines: Line[];
  speakerMap: Map<string, SpeakerItem>;
  offline: boolean;
  selectedId: string;
  focusId: string | null;
  onFocused: () => void;
  busyIds: Set<string>;
  playingId: string | null;
}

interface LineRowProps extends Omit<LineHandlers, 'onAdd' | 'onReorder'> {
  line: Line;
  index: number;
  total: number;
  speaker?: SpeakerItem;
  offline: boolean;
  selected: boolean;
  shouldFocus: boolean;
  onFocused: () => void;
  busy: boolean;
  playing: boolean;
  expanded: boolean;
  isDragging: boolean;
  dropIndicator: 'above' | 'below' | null;
  itemRef: (el: HTMLElement | null) => void;
  handleProps: HandlePointerProps;
  isRecentHandleInteraction: () => boolean;
  onToggleExpand: (id: string) => void;
  onCloseExpand: (id: string) => void;
}

const LineRow: React.FC<LineRowProps> = React.memo(
  ({
    line,
    index,
    total,
    speaker,
    offline,
    selected,
    shouldFocus,
    onFocused,
    busy,
    playing,
    expanded,
    isDragging,
    dropIndicator,
    itemRef,
    handleProps,
    isRecentHandleInteraction,
    onToggleExpand,
    onCloseExpand,
    onSelect,
    onChangeText,
    onSplit,
    onRemove,
    onDuplicate,
    onMove,
    onPlay,
    onStop,
    onDownload,
  }) => {
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const focusOnOpenRef = useRef(false);
    // 展開中に見出しを押したとき、blur で閉じた直後の click で再オープンするのを防ぐ
    const suppressOpenUntilRef = useRef(0);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

    useEffect(() => {
      if (!expanded) return;
      if (shouldFocus && inputRef.current) {
        inputRef.current.focus();
        onFocused();
        focusOnOpenRef.current = false;
        return;
      }
      if (focusOnOpenRef.current && inputRef.current) {
        focusOnOpenRef.current = false;
        const el = inputRef.current;
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
    }, [expanded, shouldFocus, onFocused]);

    const handleHeaderPointerDown = () => {
      suppressOpenUntilRef.current = expanded ? Date.now() + 600 : 0;
    };

    const handleToggle = () => {
      onSelect(line.id);
      if (Date.now() < suppressOpenUntilRef.current) {
        suppressOpenUntilRef.current = 0;
        onCloseExpand(line.id);
        return;
      }
      suppressOpenUntilRef.current = 0;
      if (!expanded) {
        focusOnOpenRef.current = true;
      }
      onToggleExpand(line.id);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing) return;
      const el = e.currentTarget;
      if (e.key === 'Enter') {
        e.preventDefault();
        const pos = el.selectionStart ?? line.text.length;
        onSplit(line.id, [line.text.slice(0, pos), line.text.slice(pos)]);
      } else if (e.key === 'Backspace' && line.text === '' && total > 1) {
        e.preventDefault();
        onRemove(line.id, true);
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const pasted = e.clipboardData.getData('text');
      if (!/[\r\n]/.test(pasted)) return;
      const el = e.target instanceof HTMLTextAreaElement ? e.target : inputRef.current;
      if (!el) return;
      e.preventDefault();
      const start = el.selectionStart ?? line.text.length;
      const end = el.selectionEnd ?? start;
      const parts = pasted.split(/\r?\n/);
      parts[0] = line.text.slice(0, start) + parts[0];
      parts[parts.length - 1] += line.text.slice(end);
      onSplit(line.id, parts);
    };

    return (
      <Box
        ref={itemRef}
        sx={{
          borderRadius: `${shapeScale.medium}px`,
          color: selected ? m3Colors.onSecondaryContainer : m3Colors.onSurface,
          backgroundColor: isDragging
            ? m3Colors.primaryContainer
            : selected
              ? m3Colors.secondaryContainer
              : 'transparent',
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
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('[data-reorder-handle="true"]')) return;
            handleHeaderPointerDown();
          }}
          onClick={(e) => {
            if (isRecentHandleInteraction()) return;
            if ((e.target as HTMLElement).closest('[data-reorder-handle="true"]')) return;
            handleToggle();
          }}
          sx={{
            ...stateLayer,
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            pl: 0.25,
            pr: 0.5,
            py: 0.5,
            borderRadius: `${shapeScale.medium}px`,
            cursor: 'pointer',
          }}
        >
          <Box
            {...handleProps}
            aria-label="ドラッグして並び替え"
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 24,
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
          <Typography
            variant="labelSmall"
            sx={{ width: 16, textAlign: 'right', color: m3Colors.onSurfaceVariant, flexShrink: 0 }}
          >
            {index + 1}
          </Typography>
          <StyleAvatar speaker={speaker} styleId={line.styleId} offline={offline} size={36} />
          <ButtonBase
            aria-label={`${index + 1}行目の入力欄を${expanded ? '閉じる' : '開く'}`}
            aria-expanded={expanded}
            onPointerDown={(e) => {
              e.stopPropagation();
              handleHeaderPointerDown();
            }}
            onClick={(e) => {
              e.stopPropagation();
              handleToggle();
            }}
            sx={{
              flex: 1,
              minWidth: 0,
              minHeight: 36,
              justifyContent: 'flex-start',
              textAlign: 'left',
              px: 0.5,
              borderRadius: `${shapeScale.small}px`,
              color: m3Colors.onSurface,
            }}
          >
            <Typography
              component="span"
              variant="bodyLarge"
              noWrap
              sx={{ display: 'block', width: '100%', minHeight: '1.5em' }}
            >
              {line.text}
            </Typography>
          </ButtonBase>
          <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
            <IconAction
              icon={busy ? <CircularProgress size={24} /> : playing ? <StopIcon /> : <PlayArrowIcon />}
              label={playing ? '停止' : '再生'}
              color={m3Colors.primary}
              disabled={busy || !line.text.trim()}
              onClick={(e) => {
                e.stopPropagation();
                playing ? onStop() : onPlay(line.id);
              }}
            />
            <IconAction
              icon={<DownloadIcon />}
              label="ダウンロード"
              disabled={busy || !line.text.trim()}
              onClick={(e) => {
                e.stopPropagation();
                onDownload(line.id);
              }}
            />
            <IconAction
              icon={<MoreVertIcon />}
              label="行の編集"
              onClick={(e) => {
                e.stopPropagation();
                setMenuAnchor(e.currentTarget);
              }}
            />
          </Stack>
        </Box>

        <Collapse in={expanded} unmountOnExit>
          <Box sx={{ px: 1, pt: 0.25, pb: 1 }}>
            <InputBase
              inputRef={inputRef}
              value={line.text}
              onChange={(e) => onChangeText(line.id, e.target.value)}
              onFocus={() => onSelect(line.id)}
              onBlur={() => onCloseExpand(line.id)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              multiline
              fullWidth
              inputProps={{ 'aria-label': `${index + 1}行目`, enterKeyHint: 'enter' }}
              sx={{
                typography: 'bodyLarge',
                width: '100%',
                px: 1.25,
                py: 0.75,
                borderRadius: `${shapeScale.small}px`,
                color: m3Colors.onSurface,
                backgroundColor: m3Colors.surfaceContainerLowest,
                overflowWrap: 'anywhere',
              }}
            />
          </Box>
        </Collapse>

        <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
          {[
            { icon: <ContentCopyIcon />, label: '複製', act: () => onDuplicate(line.id), disabled: false },
            { icon: <ArrowUpwardIcon />, label: '上へ', act: () => onMove(line.id, -1), disabled: index === 0 },
            { icon: <ArrowDownwardIcon />, label: '下へ', act: () => onMove(line.id, 1), disabled: index === total - 1 },
            { icon: <DeleteOutlineIcon />, label: '削除', act: () => onRemove(line.id), disabled: total <= 1 },
          ].map((m) => (
            <MenuItem
              key={m.label}
              disabled={m.disabled}
              onClick={(e) => {
                e.stopPropagation();
                setMenuAnchor(null);
                m.act();
              }}
            >
              <ListItemIcon>{m.icon}</ListItemIcon>
              <ListItemText>{m.label}</ListItemText>
            </MenuItem>
          ))}
        </Menu>
      </Box>
    );
  },
);
LineRow.displayName = 'LineRow';

export const LineList: React.FC<Props> = React.memo(
  ({
    lines,
    speakerMap,
    offline,
    selectedId,
    focusId,
    onFocused,
    busyIds,
    playingId,
    onSelect,
    onChangeText,
    onSplit,
    onRemove,
    onDuplicate,
    onMove,
    onReorder,
    onPlay,
    onStop,
    onDownload,
    onAdd,
  }) => {
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const { draggingIndex, overIndex, setItemRef, getHandleProps, isRecentHandleInteraction } =
      usePointerReorder(lines.length, onReorder);

    useEffect(() => {
      if (!focusId) return;
      setExpandedId(focusId);
    }, [focusId]);

    const toggleExpand = useCallback((id: string) => {
      setExpandedId((prev) => (prev === id ? null : id));
    }, []);

    const closeExpand = useCallback((id: string) => {
      setExpandedId((prev) => (prev === id ? null : prev));
    }, []);

    return (
      <Stack spacing={0.5}>
        {lines.map((line, i) => {
          const isDragging = draggingIndex === i;
          const dropIndicator =
            draggingIndex !== null && overIndex === i && draggingIndex !== i
              ? draggingIndex < i
                ? 'below'
                : 'above'
              : null;
          return (
            <LineRow
              key={line.id}
              line={line}
              index={i}
              total={lines.length}
              speaker={speakerMap.get(line.speakerUuid)}
              offline={offline}
              selected={line.id === selectedId}
              shouldFocus={focusId === line.id}
              onFocused={onFocused}
              busy={busyIds.has(line.id)}
              playing={playingId === line.id}
              expanded={expandedId === line.id}
              isDragging={isDragging}
              dropIndicator={dropIndicator}
              itemRef={setItemRef(i)}
              handleProps={getHandleProps(i)}
              isRecentHandleInteraction={isRecentHandleInteraction}
              onToggleExpand={toggleExpand}
              onCloseExpand={closeExpand}
              onSelect={onSelect}
              onChangeText={onChangeText}
              onSplit={onSplit}
              onRemove={onRemove}
              onDuplicate={onDuplicate}
              onMove={onMove}
              onPlay={onPlay}
              onStop={onStop}
              onDownload={onDownload}
            />
          );
        })}
        <Box sx={{ display: 'flex', justifyContent: 'center' }}>
          <IconAction icon={<AddIcon />} label="行を追加" variant="tonal" onClick={onAdd} />
        </Box>
      </Stack>
    );
  },
);
LineList.displayName = 'LineList';

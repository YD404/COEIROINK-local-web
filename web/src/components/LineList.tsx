import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  CircularProgress,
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
  isDragging: boolean;
  dropIndicator: 'above' | 'below' | null;
  itemRef: (el: HTMLElement | null) => void;
  handleProps: HandlePointerProps;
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
    isDragging,
    dropIndicator,
    itemRef,
    handleProps,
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
    const inputRef = useRef<HTMLInputElement>(null);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

    useEffect(() => {
      if (shouldFocus && inputRef.current) {
        inputRef.current.focus();
        onFocused();
      }
    }, [shouldFocus, onFocused]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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

    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
      const pasted = e.clipboardData.getData('text');
      if (!/[\r\n]/.test(pasted)) return;
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? line.text.length;
      const end = el.selectionEnd ?? start;
      const parts = pasted.split(/\r?\n/);
      parts[0] = line.text.slice(0, start) + parts[0];
      parts[parts.length - 1] += line.text.slice(end);
      onSplit(line.id, parts);
    };

    return (
      // 行の選択は入力欄のフォーカスでも起きるので、キーボードでは入力欄へ Tab で移れば足りる
      <Box
        ref={itemRef}
        onClick={() => onSelect(line.id)}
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
        <InputBase
          inputRef={inputRef}
          value={line.text}
          onChange={(e) => onChangeText(line.id, e.target.value)}
          onFocus={() => onSelect(line.id)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          fullWidth
          inputProps={{ 'aria-label': `${index + 1}行目`, enterKeyHint: 'enter' }}
          sx={{ typography: 'bodyLarge', minWidth: 0, flex: 1, color: m3Colors.onSurface }}
        />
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
              onClick={() => {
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
    const { draggingIndex, overIndex, setItemRef, getHandleProps } = usePointerReorder(lines.length, onReorder);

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
              isDragging={isDragging}
              dropIndicator={dropIndicator}
              itemRef={setItemRef(i)}
              handleProps={getHandleProps(i)}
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

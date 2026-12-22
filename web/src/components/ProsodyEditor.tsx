import React, { useMemo, useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Card,
  CircularProgress,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import PauseIcon from '@mui/icons-material/Pause';
import AddIcon from '@mui/icons-material/Add';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import HeightIcon from '@mui/icons-material/Height';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import CircleIcon from '@mui/icons-material/Circle';
import CircleOutlinedIcon from '@mui/icons-material/CircleOutlined';
import type { Mora, Phrase } from '../lib/types';
import { buildEditorView, EditorItem, GapState, nextGapState, phraseReading } from '../lib/prosody';
import { LiveSlider } from './LiveSlider';
import { filled, m3Colors, shapeScale, touchTarget } from '../theme/materialTheme';

interface Props {
  prosody: Phrase[];
  onToggleAccent: (pIdx: number, mIdx: number) => void;
  onChangeMora: (pIdx: number, mIdx: number, patch: Partial<Mora>) => void;
  onSetGap: (from: number, to: number, state: GapState) => void;
  onEditReading: (pIdx: number, kana: string) => Promise<void>;
  onResetTuning: () => void;
}

// 各列の高さ（値ラベル / スライダー / 高低レーン）を揃えて区切りボタンの位置を合わせる
const VALUE_H = 16;
const SLIDER_H = 96;
const LANE_H = 64;
const CARD_PAD = 0.5;

// 高さは半音単位（COEIROINK API ではモーラ単位の長さは指定できないため高さのみ）
const PITCH = { min: -6, max: 6, step: 0.5, def: 0 };

const GAP_LABEL: Record<GapState, string> = { none: '区切りなし', split: '区切り', pause: 'ポーズ' };

const gapColors = (state: GapState) =>
  state === 'pause'
    ? filled(m3Colors.primary, m3Colors.onPrimary)
    : state === 'split'
      ? filled(m3Colors.primaryContainer, m3Colors.onPrimaryContainer)
      : { color: m3Colors.outline };

const PitchSlider: React.FC<{
  value: number | undefined;
  label: string;
  onChange: (v: number | undefined) => void;
}> = ({ value, label, onChange }) => {
  const r = PITCH;
  const v = value ?? r.def;
  return (
    <>
      <ButtonBase
        aria-label={`${label} リセット`}
        onClick={() => onChange(undefined)}
        // 上は読みの編集、下はスライダーが近いので、当たり判定は高さ 24px（WCAG 2.2 AA の最小）まで
        sx={{ height: VALUE_H, px: 0.5, borderRadius: `${shapeScale.extraSmall}px`, ...touchTarget(0, 24) }}
      >
        <Typography
          variant="labelSmall"
          sx={{ fontVariantNumeric: 'tabular-nums', color: v === r.def ? m3Colors.onSurfaceVariant : m3Colors.primary }}
        >
          {v > 0 ? '+' : ''}
          {v.toFixed(1)}
        </Typography>
      </ButtonBase>
      <LiveSlider
        orientation="vertical"
        size="small"
        value={v}
        min={r.min}
        max={r.max}
        step={r.step}
        track={false}
        onChange={onChange}
        aria-label={label}
        sx={{ height: SLIDER_H - 16, my: 1 }}
      />
    </>
  );
};

interface PhraseCardProps {
  pIdx: number;
  start: number;
  phrase: Phrase;
  onToggleAccent: Props['onToggleAccent'];
  onChangeMora: Props['onChangeMora'];
  onSetGap: Props['onSetGap'];
  onEditReading: Props['onEditReading'];
}

const PhraseCard: React.FC<PhraseCardProps> = React.memo(
  ({ pIdx, start, phrase, onToggleAccent, onChangeMora, onSetGap, onEditReading }) => {
    const [editing, setEditing] = useState(false);
    const [kana, setKana] = useState('');
    const [saving, setSaving] = useState(false);

    const commit = async () => {
      if (saving || !kana.trim()) return;
      setSaving(true);
      try {
        await onEditReading(pIdx, kana.trim());
        setEditing(false);
      } catch {
        // エラー表示は親で行う
      } finally {
        setSaving(false);
      }
    };

    if (editing) {
      return (
        <Card
          variant="outlined"
          sx={{
            p: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            alignSelf: 'center',
            maxWidth: '100%',
            minWidth: 0,
          }}
        >
          <TextField
            size="small"
            label="読み"
            value={kana}
            autoFocus
            onChange={(e) => setKana(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit();
              if (e.key === 'Escape') setEditing(false);
            }}
            slotProps={{ htmlInput: { lang: 'ja' } }}
            sx={{ width: Math.max(140, kana.length * 18 + 48), maxWidth: '100%', minWidth: 0 }}
          />
          <IconButton aria-label="確定" onClick={commit} disabled={saving} sx={{ color: m3Colors.primary }}>
            {saving ? <CircularProgress size={20} /> : <CheckIcon />}
          </IconButton>
          <IconButton aria-label="取消" onClick={() => setEditing(false)}>
            <CloseIcon />
          </IconButton>
        </Card>
      );
    }

    return (
      <Card
        variant="outlined"
        role="group"
        aria-label={phraseReading(phrase)}
        sx={{ p: CARD_PAD, pt: 0, pb: 0, minWidth: 0, maxWidth: '100%' }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <ButtonBase
            aria-label="読みを編集"
            onClick={() => {
              setKana(phraseReading(phrase));
              setEditing(true);
            }}
            sx={{ gap: 0.25, px: 0.75, height: 28, borderRadius: `${shapeScale.small}px`, color: m3Colors.onSurfaceVariant }}
          >
            <EditIcon sx={{ fontSize: 16 }} />
            <Typography variant="labelMedium">読み</Typography>
          </ButtonBase>
        </Box>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'flex-end',
            flexWrap: 'nowrap',
            overflowX: 'auto',
            WebkitOverflowScrolling: 'touch',
            maxWidth: '100%',
            pt: 0.5,
            pb: 1,
          }}
        >
          {phrase.map((m, mIdx) => {
            const high = m.accent === 1;
            return (
              <Box key={mIdx} sx={{ display: 'flex', alignItems: 'flex-end', flexShrink: 0 }}>
                {mIdx > 0 && (
                  <Box sx={{ height: LANE_H, display: 'flex', alignItems: 'center' }}>
                    <IconButton
                      size="small"
                      aria-label={`${GAP_LABEL.none} → ${GAP_LABEL.split}`}
                      onClick={() => onSetGap(start + mIdx - 1, start + mIdx, 'split')}
                      // 左右はモーラのボタンと接するので、当たり判定は縦にだけ広げる
                      sx={{ width: 24, minWidth: 24, height: 36, mx: -0.25, borderRadius: `${shapeScale.small}px`, ...gapColors('none'), ...touchTarget(0) }}
                    >
                      <AddIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Box>
                )}
                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 38 }}>
                  <PitchSlider
                    value={m.pitch}
                    label={`${m.hira} 高さ`}
                    onChange={(v) => onChangeMora(pIdx, mIdx, { pitch: v })}
                  />
                  <Box
                    sx={{
                      height: LANE_H,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: high ? 'flex-start' : 'flex-end',
                    }}
                  >
                    <Button
                      variant={high ? 'contained' : 'outlined'}
                      aria-pressed={high}
                      aria-label={`${m.hira} ${high ? '高' : '低'}`}
                      onClick={() => onToggleAccent(pIdx, mIdx)}
                      sx={{ minWidth: 36, minHeight: 36, width: 36, height: 36, p: 0, typography: 'labelLarge' }}
                    >
                      {m.hira}
                    </Button>
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Card>
    );
  },
);
PhraseCard.displayName = 'PhraseCard';

// 区切りのボタンはアイコンだけでは意味が伝わらないので、凡例を添える
const Legend: React.FC = React.memo(() => (
  <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 0.5, color: m3Colors.onSurfaceVariant }} aria-hidden>
    {[
      { icon: <CircleIcon sx={{ fontSize: 14 }} />, label: '高' },
      { icon: <CircleOutlinedIcon sx={{ fontSize: 14 }} />, label: '低' },
      { icon: <AddIcon sx={{ fontSize: 14 }} />, label: '区切る' },
      { icon: <ContentCutIcon sx={{ fontSize: 14 }} />, label: '区切り' },
      { icon: <PauseIcon sx={{ fontSize: 14 }} />, label: 'ポーズ' },
    ].map((l) => (
      <Stack key={l.label} direction="row" spacing={0.25} sx={{ alignItems: 'center' }}>
        {l.icon}
        <Typography variant="labelMedium">{l.label}</Typography>
      </Stack>
    ))}
  </Stack>
));
Legend.displayName = 'Legend';

// 区切りボタンや記号が行頭・行末に取り残されないよう、後続のアクセント句とひとまとまりにする
const groupItems = (items: EditorItem[]): EditorItem[][] => {
  const groups: EditorItem[][] = [];
  let pending: EditorItem[] = [];
  items.forEach((it) => {
    pending.push(it);
    if (it.kind === 'phrase') {
      groups.push(pending);
      pending = [];
    }
  });
  if (pending.length) {
    if (groups.length) groups[groups.length - 1].push(...pending);
    else groups.push(pending);
  }
  return groups;
};

export const ProsodyEditor: React.FC<Props> = React.memo(
  ({ prosody, onToggleAccent, onChangeMora, onSetGap, onEditReading, onResetTuning }) => {
    const groups = useMemo(() => groupItems(buildEditorView(prosody)), [prosody]);

    return (
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: m3Colors.onSurfaceVariant }}>
            <HeightIcon fontSize="small" />
            <Typography variant="labelLarge">高さ</Typography>
          </Stack>
          <Box sx={{ flex: 1 }} />
          <Button startIcon={<RestartAltIcon />} aria-label="高さをリセット" onClick={onResetTuning}>
            リセット
          </Button>
        </Stack>
        <Legend />

        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', rowGap: 1.5, columnGap: 0.5 }}>
          {groups.map((group) => (
            <Box
              key={group[group.length - 1].key}
              sx={{ display: 'flex', alignItems: 'center', maxWidth: '100%', minWidth: 0 }}
            >
              {group.map((it) => {
                if (it.kind === 'phrase') {
                  return (
                    <PhraseCard
                      key={it.key}
                      pIdx={it.pIdx}
                      start={it.start}
                      phrase={it.phrase}
                      onToggleAccent={onToggleAccent}
                      onChangeMora={onChangeMora}
                      onSetGap={onSetGap}
                      onEditReading={onEditReading}
                    />
                  );
                }
                if (it.kind === 'mark') {
                  return (
                    <Box key={it.key} sx={{ display: 'flex', alignItems: 'center', px: 0.5, flexShrink: 0 }}>
                      <Typography variant="bodyLarge" sx={{ color: m3Colors.onSurfaceVariant }}>
                        {it.phrase.map((m) => m.hira).join('')}
                      </Typography>
                    </Box>
                  );
                }
                const next = nextGapState(it.state);
                return (
                  <Box
                    key={it.key}
                    sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 40, mx: 0.25, flexShrink: 0 }}
                  >
                    <IconButton
                      aria-label={it.toggle ? `${GAP_LABEL[it.state]} → ${GAP_LABEL[next]}` : GAP_LABEL[it.state]}
                      disabled={!it.toggle}
                      onClick={() => onSetGap(it.from, it.to, next)}
                      sx={{
                        width: 32,
                        height: 40,
                        borderRadius: `${shapeScale.small}px`,
                        ...touchTarget(40),
                        ...gapColors(it.state),
                        '&.Mui-disabled': gapColors(it.state),
                      }}
                    >
                      {it.state === 'pause' ? <PauseIcon fontSize="small" /> : <ContentCutIcon fontSize="small" />}
                    </IconButton>
                  </Box>
                );
              })}
            </Box>
          ))}
        </Box>
      </Stack>
    );
  },
);
ProsodyEditor.displayName = 'ProsodyEditor';

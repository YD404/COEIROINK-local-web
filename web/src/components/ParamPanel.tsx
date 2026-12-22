import React from 'react';
import {
  Box,
  Button,
  Divider,
  MenuItem,
  Select,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import SpeedIcon from '@mui/icons-material/Speed';
import HeightIcon from '@mui/icons-material/Height';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import FirstPageIcon from '@mui/icons-material/FirstPage';
import LastPageIcon from '@mui/icons-material/LastPage';
import PauseIcon from '@mui/icons-material/Pause';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import GraphicEqIcon from '@mui/icons-material/GraphicEq';
import MemoryIcon from '@mui/icons-material/Memory';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import AvTimerIcon from '@mui/icons-material/AvTimer';
import StartIcon from '@mui/icons-material/Start';
import type { SynthParams } from '../lib/types';
import { DEFAULT_PARAMS, SAMPLING_RATES } from '../lib/types';
import { IconAction } from './IconAction';
import { LiveSlider } from './LiveSlider';
import { m3Colors, shapeScale } from '../theme/materialTheme';

interface Props {
  params: SynthParams;
  // 変更した項目だけを渡す（連続操作で他の項目を古い値で上書きしないため）
  onChange: (patch: Partial<SynthParams>) => void;
  onApplyAll: () => void;
}

type NumKey = Exclude<keyof SynthParams, 'processingAlgorithm' | 'outputSamplingRate'>;

interface Row {
  key: NumKey;
  label: string;
  icon: React.ReactNode;
  min: number;
  max: number;
  step: number;
  // 自動（エンジン既定値）を許すか
  auto?: boolean;
  autoValue?: number;
}

const SPEED_ROW: Row = { key: 'speedScale', label: '話速', icon: <SpeedIcon />, min: 0.5, max: 2, step: 0.01 };
const INTONATION_ROW: Row = { key: 'intonationScale', label: '抑揚', icon: <ShowChartIcon />, min: 0, max: 2, step: 0.01 };

const MAIN_ROWS: Row[] = [
  SPEED_ROW,
  { key: 'pitchScale', label: '音高', icon: <HeightIcon />, min: -0.15, max: 0.15, step: 0.01 },
  INTONATION_ROW,
  { key: 'volumeScale', label: '音量', icon: <VolumeUpIcon />, min: 0, max: 2, step: 0.01 },
];

const TIMING_ROWS: Row[] = [
  { key: 'prePhonemeLength', label: '開始無音', icon: <FirstPageIcon />, min: 0, max: 1.5, step: 0.01 },
  { key: 'postPhonemeLength', label: '終了無音', icon: <LastPageIcon />, min: 0, max: 1.5, step: 0.01 },
  { key: 'pauseLength', label: '句読点の間', icon: <PauseIcon />, min: 0, max: 2, step: 0.01, auto: true, autoValue: 0.17 },
];

const TRIM_ROWS: Row[] = [
  { key: 'startTrimBuffer', label: '先頭トリム', icon: <FirstPageIcon />, min: 0, max: 1, step: 0.01, auto: true, autoValue: 0 },
  { key: 'endTrimBuffer', label: '末尾トリム', icon: <LastPageIcon />, min: 0, max: 1, step: 0.01, auto: true, autoValue: 0 },
  { key: 'pauseStartTrimBuffer', label: 'ポーズ前トリム', icon: <StartIcon />, min: 0, max: 1, step: 0.01, auto: true, autoValue: 0 },
  { key: 'pauseEndTrimBuffer', label: 'ポーズ後トリム', icon: <StartIcon sx={{ transform: 'scaleX(-1)' }} />, min: 0, max: 1, step: 0.01, auto: true, autoValue: 0 },
];

// 項目を表す tonal の丸アイコン。タップで初期値に戻す
const ParamIcon: React.FC<{ icon: React.ReactNode; label: string; onClick?: () => void }> = ({ icon, label, onClick }) =>
  onClick ? (
    <IconAction icon={icon} label={`${label}を初期値に戻す`} variant="tonal" onClick={onClick} />
  ) : (
    // 押せない項目用。ボタンと紛れないよう塗らない
    <Box aria-hidden sx={{ display: 'flex', p: 1, flexShrink: 0, color: m3Colors.onSurfaceVariant }}>
      {icon}
    </Box>
  );

// 項目名を上に置き、その下に操作部品を置く。横に並べるとスマホ幅でスライダーが短くなりすぎるため
const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <Box sx={{ flex: 1, minWidth: 0 }}>
    <Typography variant="labelMedium" component="div" sx={{ color: m3Colors.onSurfaceVariant }}>
      {label}
    </Typography>
    {children}
  </Box>
);

// 項目名との間が空きすぎないよう、スライダーの上下の余白を詰める（つまみの当たり判定は MUI 側で 42px ある）
const sliderSx = { py: 1.25, '@media (pointer: coarse)': { py: 1.25 } };

const ParamRow: React.FC<{
  row: Row;
  value: number | null;
  onChange: (patch: Partial<SynthParams>) => void;
  compact?: boolean;
}> = React.memo(({ row, value, onChange, compact }) => {
  const isAuto = value === null;
  const def = DEFAULT_PARAMS[row.key];
  const update = (v: number | null) => onChange({ [row.key]: v } as Partial<SynthParams>);

  return (
    <Stack
      direction="row"
      spacing={compact ? 1 : 1.5}
      sx={{ alignItems: 'center', ...(compact ? { flex: 1, minWidth: 0 } : {}) }}
    >
      <ParamIcon icon={row.icon} label={row.label} onClick={() => update(def)} />
      <Field label={row.label}>
        <LiveSlider
          size={compact ? 'small' : 'medium'}
          value={value ?? row.autoValue ?? row.min}
          min={row.min}
          max={row.max}
          step={row.step}
          disabled={isAuto}
          onChange={update}
          aria-label={row.label}
          sx={sliderSx}
        />
      </Field>
      {row.auto && !compact ? (
        <ToggleButton
          value="auto"
          size="small"
          selected={isAuto}
          aria-label={`${row.label} 自動`}
          onChange={() => update(isAuto ? row.autoValue ?? row.min : null)}
          sx={{ borderRadius: `${shapeScale.full}px`, width: 56, flexShrink: 0 }}
        >
          <Typography variant="labelLarge">{isAuto ? '自動' : (value as number).toFixed(2)}</Typography>
        </ToggleButton>
      ) : (
        <Typography
          variant={compact ? 'labelMedium' : 'labelLarge'}
          sx={{
            width: compact ? 32 : 56,
            textAlign: compact ? 'end' : 'center',
            fontVariantNumeric: 'tabular-nums',
            color: m3Colors.primary,
            flexShrink: 0,
          }}
        >
          {(value ?? row.autoValue ?? row.min).toFixed(2)}
        </Typography>
      )}
    </Stack>
  );
});
ParamRow.displayName = 'ParamRow';

const SectionIcon: React.FC<{ icon: React.ReactNode; label: string }> = ({ icon, label }) => (
  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: m3Colors.onSurfaceVariant }}>
    {icon}
    <Typography variant="labelLarge" component="h3">
      {label}
    </Typography>
    <Divider sx={{ flex: 1, pl: 0.5 }} />
  </Stack>
);

// 調声タブ用: よく使う話速・抑揚の小さいスライダー。アイコンのタップで初期値に戻す
export const QuickParams: React.FC<{ params: SynthParams; onChange: (patch: Partial<SynthParams>) => void }> = React.memo(
  ({ params, onChange }) => (
    // スマホ幅では横に並べるとスライダーが短くなりすぎるので2行にする
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.5, sm: 2 }}>
      {[SPEED_ROW, INTONATION_ROW].map((row) => (
        <ParamRow key={row.key} row={row} value={params[row.key]} onChange={onChange} compact />
      ))}
    </Stack>
  ),
);
QuickParams.displayName = 'QuickParams';

export const ParamPanel: React.FC<Props> = React.memo(({ params, onChange, onApplyAll }) => {
  const renderRows = (list: Row[]) =>
    list.map((row) => <ParamRow key={row.key} row={row} value={params[row.key]} onChange={onChange} />);

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
        <Button
          startIcon={<RestartAltIcon />}
          aria-label="すべて初期値に戻す"
          onClick={() => onChange({ ...DEFAULT_PARAMS })}
          sx={{ color: m3Colors.onSurfaceVariant }}
        >
          初期値
        </Button>
        <Button startIcon={<DoneAllIcon />} onClick={onApplyAll}>
          全行に適用
        </Button>
      </Stack>

      {renderRows(MAIN_ROWS)}
      <SectionIcon icon={<AvTimerIcon fontSize="small" />} label="間合い" />
      {renderRows(TIMING_ROWS)}
      <SectionIcon icon={<ContentCutIcon fontSize="small" />} label="トリム" />
      {renderRows(TRIM_ROWS)}
      <SectionIcon icon={<MemoryIcon fontSize="small" />} label="出力" />

      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <ParamIcon icon={<MemoryIcon />} label="加工方式" />
        <Field label="加工方式">
          <ToggleButtonGroup
            exclusive
            size="small"
            value={params.processingAlgorithm ?? 'auto'}
            onChange={(_, v) => v && onChange({ processingAlgorithm: v === 'auto' ? null : v })}
            aria-label="加工方式"
            sx={{ flexWrap: 'wrap', mt: 0.5 }}
          >
            <ToggleButton value="auto">自動</ToggleButton>
            <ToggleButton value="td-psola">PSOLA</ToggleButton>
            <ToggleButton value="world">WORLD</ToggleButton>
            <ToggleButton value="resampling">RS</ToggleButton>
          </ToggleButtonGroup>
        </Field>
      </Stack>

      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <ParamIcon icon={<GraphicEqIcon />} label="サンプリング" />
        <Field label="サンプリングレート">
          <Select
            size="small"
            value={params.outputSamplingRate}
            onChange={(e) => onChange({ outputSamplingRate: Number(e.target.value) })}
            inputProps={{ 'aria-label': 'サンプリングレート' }}
            sx={{ minWidth: 140, mt: 0.5 }}
          >
            {SAMPLING_RATES.map((r) => (
              <MenuItem key={r} value={r}>
                {r.toLocaleString()} Hz
              </MenuItem>
            ))}
          </Select>
        </Field>
      </Stack>
    </Stack>
  );
});
ParamPanel.displayName = 'ParamPanel';

import React, { useCallback, useMemo } from 'react';
import * as RadixSlider from '@radix-ui/react-slider';
import { styled } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { m3Colors, shapeScale } from '../theme/materialTheme';

export interface LiveSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  orientation?: 'horizontal' | 'vertical';
  size?: 'small' | 'medium';
  track?: 'normal' | false;
  disabled?: boolean;
  onChange: (v: number) => void;
  'aria-label'?: string;
  sx?: SxProps<Theme>;
}

// orientation ごとの基本スタイルを単一クラスで当て、sx={{ height: ... }} などの上書きを効かせる
const StyledRoot = styled(RadixSlider.Root)(({ orientation }) => ({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  boxSizing: 'border-box',
  userSelect: 'none',
  touchAction: 'none',
  WebkitTapHighlightColor: 'transparent',
  cursor: 'pointer',
  color: m3Colors.primary,
  '&[data-disabled]': {
    color: m3Colors.disabled,
    pointerEvents: 'none',
    cursor: 'default',
  },
  ...(orientation === 'vertical'
    ? {
        flexDirection: 'column',
        flexShrink: 0,
        height: '100%',
        paddingLeft: 12,
        paddingRight: 12,
      }
    : {
        width: '100%',
        paddingTop: 10,
        paddingBottom: 10,
      }),
}));

const StyledTrack = styled(RadixSlider.Track)({
  position: 'relative',
  flexGrow: 1,
  borderRadius: shapeScale.full,
  backgroundColor: m3Colors.surfaceVariant,
  '&[data-orientation="horizontal"]': {
    width: '100%',
    height: 4,
  },
  '&[data-orientation="horizontal"][data-size="small"]': {
    height: 2,
  },
  '&[data-orientation="vertical"]': {
    height: '100%',
    width: 4,
  },
  '&[data-orientation="vertical"][data-size="small"]': {
    width: 2,
  },
});

const StyledRange = styled(RadixSlider.Range)({
  position: 'absolute',
  borderRadius: 'inherit',
  backgroundColor: 'currentColor',
  '&[data-orientation="horizontal"]': {
    height: '100%',
  },
  '&[data-orientation="vertical"]': {
    width: '100%',
  },
});

const StyledThumb = styled(RadixSlider.Thumb)({
  position: 'relative',
  display: 'block',
  width: 20,
  height: 20,
  borderRadius: '50%',
  backgroundColor: 'currentColor',
  outline: 0,
  boxShadow: 'none',
  // M3の状態レイヤー（40pxの円）
  '&::before': {
    content: '""',
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: '50%',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    backgroundColor: 'currentColor',
    opacity: 0,
    pointerEvents: 'none',
    transition: 'opacity 150ms',
  },
  // つまみの当たり判定を広げ、微調整時にトラック直接タップと誤認されにくくする
  '&::after': {
    content: '""',
    position: 'absolute',
    borderRadius: '50%',
    width: 42,
    height: 42,
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
  },
  '&[data-orientation="vertical"]::after': {
    width: 32,
  },
  '@media (hover: hover)': {
    '&:hover::before': { opacity: 0.08 },
  },
  '&:active::before, &:focus-visible::before': { opacity: 0.12 },
  '&[data-disabled]::before': { opacity: 0 },
  '&:focus-visible': {
    outline: `3px solid ${m3Colors.secondary}`,
    outlineOffset: 2,
  },
});

// Pointer Events（setPointerCapture）ベースの標準スライダー（Radix UI）を
// 通常の controlled パターンで制御する。
export const LiveSlider: React.FC<LiveSliderProps> = ({
  value,
  min,
  max,
  step = 1,
  orientation = 'horizontal',
  size = 'medium',
  track = 'normal',
  disabled = false,
  onChange,
  'aria-label': ariaLabel,
  sx,
}) => {
  const values = useMemo(() => [value], [value]);
  const handleValueChange = useCallback(
    (next: number[]) => {
      const v = next[0];
      if (typeof v === 'number' && !Number.isNaN(v)) {
        onChange(v === 0 ? 0 : v);
      }
    },
    [onChange],
  );

  return (
    <StyledRoot
      value={values}
      min={min}
      max={max}
      step={step}
      orientation={orientation}
      disabled={disabled}
      thumbAlignment="center"
      onValueChange={handleValueChange}
      sx={sx}
    >
      <StyledTrack data-size={size}>
        {track !== false && <StyledRange />}
      </StyledTrack>
      <StyledThumb aria-label={ariaLabel} />
    </StyledRoot>
  );
};

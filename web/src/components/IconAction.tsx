import React from 'react';
import { ButtonBase, IconButton, Tooltip, Typography } from '@mui/material';
import { filled, m3Colors, shapeScale } from '../theme/materialTheme';

type Variant = 'standard' | 'tonal' | 'filled';

interface Props {
  icon: React.ReactNode;
  // ツールチップと読み上げに使う名前。showLabel のときはアイコンの下にも出す
  label: string;
  // 読み上げで名前より詳しく伝えたい場合
  ariaLabel?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  variant?: Variant;
  // standard のときの内容色
  color?: string;
  // アイコンの下に短いラベルを出す（ヘッダーなど、アイコンだけでは伝わらない所）
  showLabel?: boolean;
}

const disabledFill = { '&.Mui-disabled': { backgroundColor: m3Colors.disabledContainer } };

const VARIANT_SX: Record<Variant, object> = {
  standard: {},
  tonal: { ...filled(m3Colors.secondaryContainer, m3Colors.onSecondaryContainer), ...disabledFill },
  filled: { ...filled(m3Colors.primary, m3Colors.onPrimary), ...disabledFill },
};

// M3 の icon button（見た目 40px、タッチ領域 48px はテーマ側で付ける）
export const IconAction: React.FC<Props> = ({
  icon,
  label,
  ariaLabel,
  onClick,
  disabled,
  variant = 'standard',
  color,
  showLabel,
}) => {
  if (showLabel) {
    return (
      <ButtonBase
        aria-label={ariaLabel ?? label}
        onClick={onClick}
        disabled={disabled}
        sx={{
          flexDirection: 'column',
          flexShrink: 0,
          minWidth: 48,
          minHeight: 48,
          px: 0.5,
          borderRadius: `${shapeScale.medium}px`,
          color: color ?? m3Colors.onSurfaceVariant,
          '&.Mui-disabled': { color: m3Colors.disabled },
        }}
      >
        {icon}
        <Typography variant="labelMedium" component="span" sx={{ whiteSpace: 'nowrap' }}>
          {label}
        </Typography>
      </ButtonBase>
    );
  }

  const button = (
    <IconButton
      aria-label={ariaLabel ?? label}
      onClick={onClick}
      disabled={disabled}
      sx={{ flexShrink: 0, ...(color && variant === 'standard' ? { color } : {}), ...VARIANT_SX[variant] }}
    >
      {icon}
    </IconButton>
  );
  // 無効なボタンはポインターのイベントを受けないので、ツールチップを付けない
  return disabled ? button : <Tooltip title={label}>{button}</Tooltip>;
};

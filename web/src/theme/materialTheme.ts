import type { CSSProperties } from 'react';
import { createTheme } from '@mui/material';

// Material 3 Color Roles
// 指定色: テーマカラー=#1e0955, ベースカラー=#e2daf8, 警告系=#ff4284
// 他はこの3色（と白）を混ぜたトーンのみを使う。括弧内は混色の比率
const lightRoles = {
  primary: '#1e0955',
  onPrimary: '#ffffff',
  // #e2daf8 に #1e0955 を 15%。選択（secondaryContainer）や面の最上段と区別する
  primaryContainer: '#c5bbe0',
  onPrimaryContainer: '#1e0955',

  secondary: '#331d68',
  onSecondary: '#ffffff',
  secondaryContainer: '#e2daf8',
  onSecondaryContainer: '#1e0955',

  // #ff4284 上の文字は白だとAA未達のため onError は primary を使う
  // #ff4284 は白系の面で約 3.1:1 のため、文字には使わずアイコンだけに使う
  error: '#ff4284',
  onError: '#1e0955',
  errorContainer: '#ffd8e4',
  onErrorContainer: '#1e0955',

  background: '#faf8fd',
  onBackground: '#1e0955',

  // Surface Tint構造（Elevationの代わりにサーフェスの階層を色合いで表現）
  surface: '#faf8fd',
  onSurface: '#1e0955',
  surfaceVariant: '#e2daf8',
  onSurfaceVariant: '#4a3f6b',
  surfaceContainerLowest: '#ffffff',
  surfaceContainerLow: '#f7f4fc',
  surfaceContainer: '#f1ebfa',
  surfaceContainerHigh: '#ebe2f8',
  surfaceContainerHighest: '#e2daf8',

  inverseSurface: '#1e0955',
  inverseOnSurface: '#ffffff',
  // inverseSurface 上の警告アイコン（M3 にない役割。ダークでは #ff4284 が反転面で足りないため）
  inverseError: '#ff4284',

  outline: '#7a708e',
  outlineVariant: '#cfc4e5',

  // M3 の無効状態: onSurface の 38%（内容）と 12%（塗り）
  disabled: 'rgba(30, 9, 85, 0.38)',
  disabledContainer: 'rgba(30, 9, 85, 0.12)',
};

type M3Roles = typeof lightRoles;

// ダーク: テーマカラーを反転（文字 #e2daf8）。背景はライトの #faf8fd と対になるよう黒に近づけ、
// その上に載る面は #1e0955 から始めて #e2daf8 を混ぜて段階を作る。#ff4284 は 5% 以内の面でだけ 4.5:1 を満たす
const darkRoles: M3Roles = {
  primary: '#e2daf8',
  onPrimary: '#1e0955',
  primaryContainer: '#594886', // 30%
  onPrimaryContainer: '#e2daf8',

  secondary: '#c5bbe0',
  onSecondary: '#1e0955',
  secondaryContainer: '#493779', // 22%
  onSecondaryContainer: '#e2daf8',

  error: '#ff4284',
  onError: '#1e0955',
  errorContainer: '#621a63', // #1e0955 に #ff4284 を 30%
  onErrorContainer: '#e2daf8',

  background: '#0b031e', // 黒に #1e0955 を 35%
  onBackground: '#e2daf8',

  surface: '#0b031e',
  onSurface: '#e2daf8',
  surfaceVariant: '#493779', // 22%
  onSurfaceVariant: '#c5bbe0', // #e2daf8 に #1e0955 を 15%
  surfaceContainerLowest: '#080215', // 黒に #1e0955 を 25%
  surfaceContainerLow: '#1e0955',
  surfaceContainer: '#28135d', // 5%
  surfaceContainerHigh: '#2e1a62', // 8%
  surfaceContainerHighest: '#342067', // 11%

  inverseSurface: '#e2daf8',
  inverseOnSurface: '#1e0955',
  inverseError: '#a52b71', // #ff4284 に #1e0955 を 40%

  outline: '#8a7caf', // 55%
  outlineVariant: '#594886', // 30%

  disabled: 'rgba(226, 218, 248, 0.38)',
  disabledContainer: 'rgba(226, 218, 248, 0.12)',
};

// 画面側はこの CSS 変数を参照する。ライト・ダークは画面の設定（既定は OS の設定）で切り替わる
export const m3Colors = Object.fromEntries(
  Object.keys(lightRoles).map((k) => [k, `var(--mui-palette-m3-${k})`]),
) as M3Roles;

// Material 3 Shape Scale
export const shapeScale = {
  none: 0,
  extraSmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  extraLarge: 28,
  full: 9999,
};

// Material 3 Typography Scale
export const typographyScale = {
  displayLarge: { fontSize: '3.5625rem', lineHeight: '4rem', fontWeight: 400 },
  displayMedium: { fontSize: '2.8125rem', lineHeight: '3.25rem', fontWeight: 400 },
  displaySmall: { fontSize: '2.25rem', lineHeight: '2.75rem', fontWeight: 400 },
  headlineLarge: { fontSize: '2rem', lineHeight: '2.5rem', fontWeight: 400 },
  headlineMedium: { fontSize: '1.75rem', lineHeight: '2.25rem', fontWeight: 400 },
  headlineSmall: { fontSize: '1.5rem', lineHeight: '2rem', fontWeight: 400 },
  titleLarge: { fontSize: '1.375rem', lineHeight: '1.75rem', fontWeight: 400 },
  titleMedium: { fontSize: '1rem', lineHeight: '1.5rem', fontWeight: 500 },
  titleSmall: { fontSize: '0.875rem', lineHeight: '1.25rem', fontWeight: 500 },
  bodyLarge: { fontSize: '1rem', lineHeight: '1.5rem', fontWeight: 400 },
  bodyMedium: { fontSize: '0.875rem', lineHeight: '1.25rem', fontWeight: 400 },
  bodySmall: { fontSize: '0.75rem', lineHeight: '1rem', fontWeight: 400 },
  labelLarge: { fontSize: '0.875rem', lineHeight: '1.25rem', fontWeight: 500 },
  labelMedium: { fontSize: '0.75rem', lineHeight: '1rem', fontWeight: 500 },
  labelSmall: { fontSize: '0.6875rem', lineHeight: '1rem', fontWeight: 500 },
};

type M3TypeName = keyof typeof typographyScale;

declare module '@mui/material/styles' {
  interface TypographyVariants extends Record<M3TypeName, CSSProperties> {}
  interface TypographyVariantsOptions extends Partial<Record<M3TypeName, CSSProperties>> {}
  interface Palette {
    m3: M3Roles;
  }
  interface PaletteOptions {
    m3?: M3Roles;
  }
}

declare module '@mui/material/Typography' {
  interface TypographyPropsVariantOverrides extends Record<M3TypeName, true> {}
}

const variantMapping: Record<M3TypeName, string> = {
  displayLarge: 'h1',
  displayMedium: 'h1',
  displaySmall: 'h1',
  headlineLarge: 'h2',
  headlineMedium: 'h2',
  headlineSmall: 'h2',
  titleLarge: 'h1',
  titleMedium: 'h3',
  titleSmall: 'h4',
  bodyLarge: 'p',
  bodyMedium: 'p',
  bodySmall: 'p',
  labelLarge: 'span',
  labelMedium: 'span',
  labelSmall: 'span',
};

// M3 の状態レイヤー: 内容色（currentColor）を hover で 8%、フォーカス・押下で 12% 重ねる
// 要素に position（relative など）と角丸があれば、その形に沿って重なる
export const stateLayer = {
  '&::before': {
    content: '""',
    position: 'absolute',
    inset: 0,
    borderRadius: 'inherit',
    backgroundColor: 'currentColor',
    opacity: 0,
    pointerEvents: 'none',
    transition: 'opacity 150ms',
  },
  '@media (hover: hover)': { '&:hover::before': { opacity: 0.08 } },
  '&:active::before, &.Mui-focusVisible::before': { opacity: 0.12 },
  '&.Mui-disabled::before': { opacity: 0 },
} as const;

// 見た目の大きさは変えずに、当たり判定だけを広げる（M3 の最小タッチ領域は 48px）
// 隣と近い向きは 0 を渡して広げない
export const touchTarget = (width = 48, height = 48) => ({
  '&::after': {
    content: '""',
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: `max(100%, ${width}px)`,
    height: `max(100%, ${height}px)`,
    transform: 'translate(-50%, -50%)',
  },
});

// 塗りのあるボタン（M3 の filled / tonal）。状態はレイヤーで表すので hover でも塗りは変えない
export const filled = (bg: string, fg: string) => ({
  backgroundColor: bg,
  color: fg,
  '&:hover': { backgroundColor: bg },
});

const palette = (r: M3Roles) => ({
  m3: r,
  primary: { main: r.primary, contrastText: r.onPrimary },
  secondary: { main: r.secondary, contrastText: r.onSecondary },
  error: { main: r.error, contrastText: r.onError },
  background: { default: r.background, paper: r.surfaceContainerLow },
  text: { primary: r.onSurface, secondary: r.onSurfaceVariant, disabled: r.disabled },
  divider: r.outlineVariant,
  // MUI 独自の hover・フォーカスの背景は使わず、状態レイヤーに任せる
  action: {
    active: r.onSurfaceVariant,
    hover: 'transparent',
    hoverOpacity: 0,
    focus: 'transparent',
    focusOpacity: 0,
    disabled: r.disabled,
    disabledBackground: r.disabledContainer,
  },
});

// MUI テーマインスタンス
export const theme = createTheme({
  // 画面からテーマを選べるよう、配色は data 属性で切り替える（未選択時は OS の設定に従う）
  cssVariables: { colorSchemeSelector: 'data' },
  colorSchemes: {
    light: { palette: palette(lightRoles) },
    dark: { palette: palette(darkRoles) },
  },
  shape: {
    borderRadius: shapeScale.medium,
  },
  typography: {
    fontFamily: [
      '-apple-system',
      'BlinkMacSystemFont',
      '"Hiragino Sans"',
      '"Noto Sans JP"',
      '"Yu Gothic UI"',
      '"Segoe UI"',
      'Roboto',
      'sans-serif',
    ].join(','),
    ...typographyScale,
    h1: typographyScale.displayLarge,
    h2: typographyScale.displayMedium,
    h3: typographyScale.displaySmall,
    h4: typographyScale.headlineLarge,
    h5: typographyScale.headlineMedium,
    h6: typographyScale.headlineSmall,
    subtitle1: typographyScale.titleLarge,
    subtitle2: typographyScale.titleMedium,
    body1: typographyScale.bodyLarge,
    body2: typographyScale.bodyMedium,
    button: { ...typographyScale.labelLarge, textTransform: 'none' },
    caption: typographyScale.bodySmall,
    overline: typographyScale.labelSmall,
  },
  // Elevation（影）を無効化し、Surface Tintで階層を表現
  shadows: Array(25).fill('none') as any,
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: m3Colors.background,
          color: m3Colors.onBackground,
          margin: 0,
          padding: 0,
          WebkitTapHighlightColor: 'transparent',
        },
      },
    },
    MuiTypography: {
      defaultProps: { variantMapping },
    },
    // 波紋は使わず、全ボタン共通の状態レイヤーとフォーカスリングで状態を表す
    MuiButtonBase: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          ...stateLayer,
          '&.Mui-focusVisible': { outline: `3px solid ${m3Colors.secondary}`, outlineOffset: 2 },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: { boxShadow: 'none', backgroundImage: 'none' },
      },
    },
    // Top App Bar (M3 small)
    MuiAppBar: {
      defaultProps: { elevation: 0, color: 'inherit' },
      styleOverrides: {
        root: {
          backgroundColor: m3Colors.surfaceContainer,
          color: m3Colors.onSurface,
          boxShadow: 'none',
        },
      },
    },
    MuiToolbar: {
      styleOverrides: {
        root: { minHeight: 64, '@media (min-width:600px)': { minHeight: 64 } },
      },
    },
    // Primary tabs (M3)
    MuiTabs: {
      styleOverrides: {
        root: { borderBottom: `1px solid ${m3Colors.outlineVariant}` },
        indicator: {
          height: 3,
          borderTopLeftRadius: 3,
          borderTopRightRadius: 3,
          backgroundColor: m3Colors.primary,
        },
      },
    },
    MuiTab: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          ...typographyScale.titleSmall,
          textTransform: 'none',
          minHeight: 48,
          color: m3Colors.onSurfaceVariant,
          '&.Mui-selected': { color: m3Colors.primary },
          '&.Mui-focusVisible': { outlineOffset: -3 },
        },
      },
    },
    // FAB (M3: primary container / shape large)
    MuiFab: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          ...filled(m3Colors.primaryContainer, m3Colors.onPrimaryContainer),
          borderRadius: shapeScale.large,
          boxShadow: 'none',
          minWidth: 56,
          height: 56,
          '&:active': { boxShadow: 'none' },
        },
        extended: {
          ...typographyScale.labelLarge,
          textTransform: 'none',
          height: 56,
          padding: '0 20px 0 16px',
          borderRadius: shapeScale.large,
        },
      },
    },
    MuiButton: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          ...touchTarget(0),
          minHeight: 40,
          borderRadius: shapeScale.full,
          textTransform: 'none',
          boxShadow: 'none',
          '&:hover': { boxShadow: 'none' },
        },
        contained: filled(m3Colors.primary, m3Colors.onPrimary),
        outlined: {
          borderColor: m3Colors.outline,
          color: m3Colors.primary,
        },
      },
    },
    // M3 icon button: 見た目 40px、タッチ領域 48px
    MuiIconButton: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: { ...touchTarget(), color: m3Colors.onSurfaceVariant },
      },
    },
    // Segmented button (M3)
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: { borderRadius: shapeScale.full },
        grouped: {
          '&:first-of-type': {
            borderTopLeftRadius: shapeScale.full,
            borderBottomLeftRadius: shapeScale.full,
          },
          '&:last-of-type': {
            borderTopRightRadius: shapeScale.full,
            borderBottomRightRadius: shapeScale.full,
          },
        },
      },
    },
    MuiToggleButton: {
      defaultProps: { disableRipple: true },
      styleOverrides: {
        root: {
          ...touchTarget(0),
          textTransform: 'none',
          color: m3Colors.onSurface,
          borderColor: m3Colors.outline,
          paddingLeft: 12,
          paddingRight: 12,
          '&.Mui-selected': filled(m3Colors.secondaryContainer, m3Colors.onSecondaryContainer),
        },
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: {
          backgroundColor: m3Colors.surfaceContainerLow,
          borderRadius: shapeScale.medium,
          boxShadow: 'none',
        },
      },
      variants: [
        {
          props: { variant: 'outlined' },
          style: {
            backgroundColor: m3Colors.surface,
            borderColor: m3Colors.outlineVariant,
          },
        },
      ],
    },
    MuiChip: {
      styleOverrides: {
        root: {
          ...typographyScale.labelLarge,
          borderRadius: shapeScale.small,
          height: 32,
          '&.MuiChip-clickable': touchTarget(0),
        },
        outlined: {
          borderColor: m3Colors.outline,
          color: m3Colors.onSurfaceVariant,
          '&.MuiChip-clickable:hover, &.Mui-focusVisible': { backgroundColor: 'transparent' },
        },
        filled: {
          ...filled(m3Colors.secondaryContainer, m3Colors.onSecondaryContainer),
          '&.MuiChip-clickable:hover, &.Mui-focusVisible': { backgroundColor: m3Colors.secondaryContainer },
        },
      },
    },
    MuiAvatar: {
      styleOverrides: {
        root: {
          backgroundColor: m3Colors.primaryContainer,
          color: m3Colors.onPrimaryContainer,
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: shapeScale.extraSmall,
          backgroundColor: m3Colors.surfaceContainerLowest,
        },
        notchedOutline: { borderColor: m3Colors.outline },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          backgroundColor: m3Colors.surfaceContainer,
          borderRadius: shapeScale.extraSmall,
        },
      },
    },
    // M3 のメニュー項目は Label Large
    MuiMenuItem: {
      styleOverrides: {
        root: {
          ...typographyScale.labelLarge,
          minHeight: 48,
          color: m3Colors.onSurface,
          '& .MuiListItemText-primary': typographyScale.labelLarge,
          '&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible': {
            backgroundColor: m3Colors.secondaryContainer,
            color: m3Colors.onSecondaryContainer,
          },
        },
      },
    },
    MuiListItemIcon: {
      styleOverrides: {
        root: { color: m3Colors.onSurfaceVariant },
      },
    },
    MuiTooltip: {
      defaultProps: { enterTouchDelay: 400, disableInteractive: true },
      styleOverrides: {
        tooltip: {
          backgroundColor: m3Colors.inverseSurface,
          color: m3Colors.inverseOnSurface,
          borderRadius: shapeScale.extraSmall,
          ...typographyScale.bodySmall,
        },
      },
    },
    MuiSnackbarContent: {
      styleOverrides: {
        root: {
          backgroundColor: m3Colors.inverseSurface,
          color: m3Colors.inverseOnSurface,
          borderRadius: shapeScale.extraSmall,
        },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: { backgroundColor: m3Colors.primaryContainer },
        bar: { backgroundColor: m3Colors.primary },
      },
    },
  },
});

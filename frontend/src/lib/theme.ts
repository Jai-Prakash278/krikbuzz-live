import { theme as antdTheme, type ThemeConfig } from 'antd';

/**
 * Single Ant Design theme config synchronized with `src/index.css` CSS variables
 * and Tailwind v4 `@theme` tokens (Phase UI3.1).
 */
export const KB_TOKENS = {
  bg: '#080D18',
  surface: '#101828',
  elevated: '#172235',
  inset: '#0B111E',
  border: '#243248',
  borderHover: '#334663',
  text: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accent: '#22C55E',
  accentHover: '#16A34A',
  accentActive: '#15803D',
  accentFg: '#052E16',
  ai: '#A78BFA',
  warning: '#F59E0B',
  danger: '#EF4444',
  info: '#38BDF8',
} as const;

export const krikbuzzTheme: ThemeConfig = {
  algorithm: antdTheme.darkAlgorithm,
  token: {
    colorPrimary: KB_TOKENS.accent,
    colorPrimaryHover: KB_TOKENS.accentHover,
    colorPrimaryActive: KB_TOKENS.accentActive,
    colorInfo: KB_TOKENS.info,
    colorSuccess: KB_TOKENS.accent,
    colorWarning: KB_TOKENS.warning,
    colorError: KB_TOKENS.danger,
    colorBgBase: KB_TOKENS.bg,
    colorBgLayout: KB_TOKENS.bg,
    colorBgContainer: KB_TOKENS.surface,
    colorBgElevated: KB_TOKENS.elevated,
    colorBorder: KB_TOKENS.border,
    colorBorderSecondary: '#1D2A3D',
    colorText: KB_TOKENS.text,
    colorTextSecondary: KB_TOKENS.textSecondary,
    colorTextTertiary: KB_TOKENS.textMuted,
    colorTextPlaceholder: '#64748B',
    colorLink: KB_TOKENS.accent,
    colorLinkHover: '#4ADE80',
    borderRadius: 8,
    borderRadiusLG: 12,
    borderRadiusSM: 4,
    controlHeight: 36,
    controlHeightLG: 42,
    controlHeightSM: 30,
    fontSize: 14,
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  },
  components: {
    Button: {
      primaryColor: KB_TOKENS.accentFg,
      defaultBg: KB_TOKENS.elevated,
      defaultColor: KB_TOKENS.text,
      defaultBorderColor: KB_TOKENS.border,
      defaultHoverBg: '#1E2C44',
      defaultHoverColor: KB_TOKENS.text,
      defaultHoverBorderColor: KB_TOKENS.borderHover,
      fontWeight: 600,
    },
    Card: {
      colorBgContainer: KB_TOKENS.surface,
      colorBorderSecondary: KB_TOKENS.border,
    },
    Input: {
      colorBgContainer: KB_TOKENS.inset,
      activeBorderColor: KB_TOKENS.accent,
      hoverBorderColor: KB_TOKENS.borderHover,
      colorBorder: KB_TOKENS.border,
    },
    Select: {
      colorBgContainer: KB_TOKENS.inset,
      optionSelectedBg: 'rgba(34, 197, 94, 0.16)',
      optionActiveBg: '#1E2C44',
      selectorBg: KB_TOKENS.inset,
    },
    Segmented: {
      trackBg: KB_TOKENS.inset,
      itemSelectedBg: KB_TOKENS.elevated,
      itemSelectedColor: KB_TOKENS.text,
      itemColor: KB_TOKENS.textMuted,
    },
    Tabs: {
      inkBarColor: KB_TOKENS.accent,
      itemSelectedColor: KB_TOKENS.text,
      itemColor: KB_TOKENS.textMuted,
      itemHoverColor: KB_TOKENS.textSecondary,
    },
    Table: {
      colorBgContainer: KB_TOKENS.surface,
      headerBg: KB_TOKENS.elevated,
      headerColor: KB_TOKENS.textMuted,
      rowHoverBg: 'rgba(23, 34, 53, 0.6)',
      borderColor: KB_TOKENS.border,
    },
    Tag: {
      defaultBg: KB_TOKENS.elevated,
      defaultColor: KB_TOKENS.textSecondary,
    },
    Tooltip: {
      colorBgSpotlight: KB_TOKENS.elevated,
      colorTextLightSolid: KB_TOKENS.text,
    },
    Dropdown: {
      colorBgElevated: KB_TOKENS.elevated,
      controlItemBgHover: '#1E2C44',
    },
    Modal: {
      contentBg: KB_TOKENS.surface,
      headerBg: KB_TOKENS.surface,
    },
    Alert: {
      defaultPadding: '10px 14px',
    },
    Skeleton: {
      gradientFromColor: '#131D2F',
      gradientToColor: '#1E2B42',
    },
    Spin: {
      colorPrimary: KB_TOKENS.accent,
    },
    Empty: {
      colorText: KB_TOKENS.textMuted,
    },
    Message: {
      contentBg: KB_TOKENS.elevated,
    },
    Notification: {
      colorBgElevated: KB_TOKENS.elevated,
    },
  },
};

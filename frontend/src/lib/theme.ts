import { theme as antdTheme, type ThemeConfig } from 'antd';

export const krikbuzzTheme: ThemeConfig = {
  algorithm: antdTheme.darkAlgorithm,
  token: {
    colorPrimary: '#22C55E',
    colorInfo: '#A78BFA',
    colorSuccess: '#22C55E',
    colorWarning: '#F59E0B',
    colorError: '#EF4444',
    colorBgBase: '#0B1120',
    colorBgContainer: '#151E2E',
    colorBgElevated: '#1E293B',
    colorBorder: '#263449',
    colorText: '#F8FAFC',
    colorTextSecondary: '#94A3B8',
    borderRadius: 10,
    fontFamily:
      "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  },
  components: {
    Button: {
      primaryColor: '#052E16',
      fontWeight: 600,
    },
    Input: {
      colorBgContainer: '#0B1120',
      activeBorderColor: '#22C55E',
    },
    Card: {
      colorBgContainer: '#151E2E',
    },
    Table: {
      colorBgContainer: '#151E2E',
      headerBg: '#1E293B',
      borderColor: '#263449',
    },
  },
};

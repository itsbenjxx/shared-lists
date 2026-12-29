import { useColorScheme } from 'react-native';

const light = {
  bg: '#FFFFFF',
  surface: '#F2F4F7',
  text: '#101828',
  muted: '#667085',
  primary: '#2563EB',
  onPrimary: '#FFFFFF',
  danger: '#DC2626',
  border: '#D0D5DD',
};

const dark: typeof light = {
  bg: '#0B0F17',
  surface: '#161B26',
  text: '#F2F4F7',
  muted: '#98A2B3',
  primary: '#60A5FA',
  onPrimary: '#0B0F17',
  danger: '#F87171',
  border: '#344054',
};

export type Theme = typeof light;

export function themeFor(scheme: 'light' | 'dark' | null | undefined): Theme {
  return scheme === 'dark' ? dark : light;
}

export function useTheme(): Theme {
  return themeFor(useColorScheme());
}

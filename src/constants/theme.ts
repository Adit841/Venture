import { Platform } from 'react-native';

import '@/global.css';

/** Solo Leveling "System" palette — always dark. */
export const SystemColors = {
  background: '#050A14',
  panel: '#0B1524',
  panelElevated: '#122033',
  border: '#1E3A5F',
  glow: '#3BA7FF',
  glowSoft: 'rgba(59, 167, 255, 0.18)',
  text: '#E8F4FF',
  textSecondary: '#7E9BB8',
  textMuted: '#4F6B86',
  gold: '#F0C14A',
  success: '#3DDC97',
  danger: '#FF5C7A',
  str: '#FF6B6B',
  agi: '#4ECDC4',
  vit: '#45B7D1',
  int: '#A78BFA',
  discipline: '#F0C14A',
  xpTrack: '#1A2A40',
  xpFill: '#3BA7FF',
} as const;

/** Kept for existing themed helpers; both map to System dark. */
export const Colors = {
  light: {
    text: SystemColors.text,
    background: SystemColors.background,
    backgroundElement: SystemColors.panel,
    backgroundSelected: SystemColors.panelElevated,
    textSecondary: SystemColors.textSecondary,
  },
  dark: {
    text: SystemColors.text,
    background: SystemColors.background,
    backgroundElement: SystemColors.panel,
    backgroundSelected: SystemColors.panelElevated,
    textSecondary: SystemColors.textSecondary,
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    /** Google Fonts: Lato (loaded in `+html.tsx`) */
    sans: 'Lato, var(--font-display)',
    serif: "'Redaction 35', var(--font-serif)",
    rounded: 'Lato, var(--font-rounded)',
    /** Google Fonts: Roboto Mono for System labels */
    mono: "'Roboto Mono', var(--font-mono)",
  },
});


export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

/** Extra scroll padding so content clears the tab bar. */
export const BottomTabInset =
  Platform.select({ ios: 50, android: 80, web: 84 }) ?? 0;

export const MaxContentWidth = 800;

/** Shared screen content container for consistent mobile/desktop layout. */
export const screenContentBase = {
  width: '100%' as const,
  maxWidth: MaxContentWidth,
  alignSelf: 'center' as const,
};

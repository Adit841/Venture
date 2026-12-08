/**
 * Hunter System is always dark. Light palette is mapped to the same System colors.
 * https://docs.expo.dev/guides/color-schemes/
 */

import { Colors } from '@/constants/theme';

export function useTheme() {
  return Colors.dark;
}

import { useColorScheme as useRNColorScheme } from 'react-native';

/**
 * Web color scheme. Prefer the live RN value; fall back to light when unset.
 * (Avoids a hydration effect that tripped react-hooks/set-state-in-effect.)
 */
export function useColorScheme() {
  return useRNColorScheme() ?? 'light';
}

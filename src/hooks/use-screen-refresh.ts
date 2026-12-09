import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

/**
 * Refresh when the screen gains focus or the app returns to foreground.
 * Only the focused screen refreshes on AppState — avoids concurrent SQLite
 * transactions from every mounted tab refreshing at once.
 */
export function useScreenRefresh(refresh: () => void | Promise<void>): void {
  const isFocusedRef = useRef(false);
  const inflightRef = useRef<Promise<void> | null>(null);
  const refreshRef = useRef(refresh);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  const runRefresh = useCallback(() => {
    if (inflightRef.current) {
      return inflightRef.current;
    }
    const run = Promise.resolve()
      .then(() => refreshRef.current())
      .finally(() => {
        if (inflightRef.current === run) {
          inflightRef.current = null;
        }
      });
    inflightRef.current = run;
    return run;
  }, []);

  useFocusEffect(
    useCallback(() => {
      isFocusedRef.current = true;
      void runRefresh();
      return () => {
        isFocusedRef.current = false;
      };
    }, [runRefresh])
  );

  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next === 'active' && isFocusedRef.current) {
        void runRefresh();
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [runRefresh]);
}

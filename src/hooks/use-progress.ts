import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getDatabase } from '@/db/client';
import { ensureProgressDemoData, getProgressSnapshot } from '@/db/queries';
import type { ProgressSnapshot } from '@/types/hunter';

export function useProgress() {
  const [snapshot, setSnapshot] = useState<ProgressSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const db = await getDatabase();
      await ensureProgressDemoData(db);
      setSnapshot(await getProgressSnapshot(db));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load progress');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  return { snapshot, loading, error, refresh };
}

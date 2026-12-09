import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getProgressSnapshot } from '@/db/queries';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';
import type { ProgressSnapshot } from '@/types/hunter';

export function useProgress() {
  const [snapshot, setSnapshot] = useState<ProgressSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);
      const db = await getDatabase();
      setSnapshot(await getProgressSnapshot(db));
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load progress');
    } finally {
      setLoading(false);
    }
  }, []);

  useScreenRefresh(refresh);

  return { snapshot, loading, error, refresh };
}

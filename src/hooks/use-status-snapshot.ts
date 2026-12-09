import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getStatusSnapshot } from '@/db/queries';
import {
  submitRankTrial,
  type SubmitRankTrialInput,
  type SubmitRankTrialResult,
} from '@/game/rank-engine';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';
import type { StatusSnapshot } from '@/types/hunter';

export function useStatusSnapshot() {
  const [snapshot, setSnapshot] = useState<StatusSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const trialInflight = useRef(false);
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);
      const db = await getDatabase();
      const next = await getStatusSnapshot(db);
      setSnapshot(next);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load status');
    } finally {
      setLoading(false);
    }
  }, []);
  const submitTrial = useCallback(
    async (input: SubmitRankTrialInput = {}): Promise<SubmitRankTrialResult> => {
      if (trialInflight.current) {
        return {
          ok: false,
          code: 'trial_already_pending',
          message: 'Rank trial submission already in progress',
        };
      }
      trialInflight.current = true;
      try {
        const db = await getDatabase();
        const result = await submitRankTrial(db, input);
        if (result.ok) {
          await refresh();
        }
        return result;
      } finally {
        trialInflight.current = false;
      }
    },
    [refresh]
  );

  useScreenRefresh(refresh);

  return { snapshot, loading, error, refresh, submitTrial };
}

import { useCallback, useState } from 'react';

import { getDatabase } from '@/db/client';
import {
  ensureDailyRollover,
  getRolloverFreezeState,
  type RolloverFreezeState,
} from '@/game/daily-rollover-engine';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';

export function useRolloverFreeze() {
  const [freeze, setFreeze] = useState<RolloverFreezeState | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const db = await getDatabase();
      // Keep freeze state aligned with the same cursor Status/Quests already advance.
      await ensureDailyRollover(db);
      const next = await getRolloverFreezeState(db);
      setFreeze(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useScreenRefresh(refresh);

  const frozen = freeze?.freezeReason != null;

  return { freeze, frozen, loading, refresh };
}
import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getQuestLogEntries, getWeeklyBosses } from '@/db/queries';
import { listSpecialQuestAttempts } from '@/game/special-quest-engine';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';
import type { QuestLogEntry, SpecialQuestAttempt, WeeklyBoss } from '@/types/hunter';

export function useQuestLog() {
  const [entries, setEntries] = useState<QuestLogEntry[]>([]);
  const [bosses, setBosses] = useState<WeeklyBoss[]>([]);
  const [specialAttempts, setSpecialAttempts] = useState<SpecialQuestAttempt[]>([]);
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
      // getWeeklyBosses may write (ensureWeeklyBossState) — keep DB work sequential.
      const nextBosses = await getWeeklyBosses(db);
      const nextEntries = await getQuestLogEntries(db);
      const nextSpecials = await listSpecialQuestAttempts(db);
      setEntries(nextEntries);
      setBosses(nextBosses);
      setSpecialAttempts(nextSpecials);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quest log');
    } finally {
      setLoading(false);
    }
  }, []);

  useScreenRefresh(refresh);

  return { entries, bosses, specialAttempts, loading, error, refresh };
}

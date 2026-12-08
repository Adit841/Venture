import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getDatabase } from '@/db/client';
import { ensureQuestLogDemoData, getQuestLogEntries, getWeeklyBosses } from '@/db/queries';
import { listSpecialQuestAttempts } from '@/game/special-quest-engine';
import type { QuestLogEntry, SpecialQuestAttempt, WeeklyBoss } from '@/types/hunter';

export function useQuestLog() {
  const [entries, setEntries] = useState<QuestLogEntry[]>([]);
  const [bosses, setBosses] = useState<WeeklyBoss[]>([]);
  const [specialAttempts, setSpecialAttempts] = useState<SpecialQuestAttempt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const db = await getDatabase();
      await ensureQuestLogDemoData(db);
      const [nextEntries, nextBosses, nextSpecials] = await Promise.all([
        getQuestLogEntries(db),
        getWeeklyBosses(db),
        listSpecialQuestAttempts(db),
      ]);
      setEntries(nextEntries);
      setBosses(nextBosses);
      setSpecialAttempts(nextSpecials);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quest log');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  return { entries, bosses, specialAttempts, loading, error, refresh };
}

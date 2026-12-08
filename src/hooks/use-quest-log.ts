import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getDatabase } from '@/db/client';
import { ensureQuestLogDemoData, getQuestLogEntries, getWeeklyBosses } from '@/db/queries';
import type { QuestLogEntry, WeeklyBoss } from '@/types/hunter';

export function useQuestLog() {
  const [entries, setEntries] = useState<QuestLogEntry[]>([]);
  const [bosses, setBosses] = useState<WeeklyBoss[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const db = await getDatabase();
      await ensureQuestLogDemoData(db);
      const [nextEntries, nextBosses] = await Promise.all([
        getQuestLogEntries(db),
        getWeeklyBosses(db),
      ]);
      setEntries(nextEntries);
      setBosses(nextBosses);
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

  return { entries, bosses, loading, error, refresh };
}

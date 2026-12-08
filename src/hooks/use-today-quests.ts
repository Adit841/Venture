import { useCallback, useEffect, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getTodayQuests, markQuestCompleted } from '@/db/queries';
import type { DailyQuest } from '@/types/hunter';

export function useTodayQuests() {
  const [quests, setQuests] = useState<DailyQuest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const db = await getDatabase();
      const next = await getTodayQuests(db);
      setQuests(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quests');
    } finally {
      setLoading(false);
    }
  }, []);

  const completeQuest = useCallback(async (questId: number) => {
    const db = await getDatabase();
    await markQuestCompleted(db, questId);
    await refresh();
  }, [refresh]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const completedCount = quests.filter((q) =>
    q.status === 'completed' || q.status === 'approved'
  ).length;

  return {
    quests,
    loading,
    error,
    refresh,
    completeQuest,
    completedCount,
    totalCount: quests.length,
  };
}

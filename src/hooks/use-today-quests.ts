import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getTodayQuests } from '@/db/queries';
import { completeQuest as completeQuestEngine } from '@/game/quest-engine';
import type { CompleteQuestInput, CompleteQuestResult } from '@/game/types';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';
import type { DailyQuest } from '@/types/hunter';

/** Legacy daily-only hook. Prefer `useQuestBoard` for the Quests screen. */
export function useTodayQuests() {
  const [quests, setQuests] = useState<DailyQuest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const inflight = useRef(new Set<number>());
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);
      const db = await getDatabase();
      const next = await getTodayQuests(db);
      setQuests(next);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quests');
    } finally {
      setLoading(false);
    }
  }, []);

  const completeQuest = useCallback(
    async (
      questId: number,
      input: CompleteQuestInput = {}
    ): Promise<CompleteQuestResult> => {
      if (inflight.current.has(questId)) {
        return {
          ok: false,
          code: 'not_pending',
          message: 'Quest completion already in progress',
        };
      }

      inflight.current.add(questId);
      try {
        const db = await getDatabase();
        const result = await completeQuestEngine(db, questId, input);
        if (result.ok) {
          await refresh();
        }
        return result;
      } finally {
        inflight.current.delete(questId);
      }
    },
    [refresh]
  );

  useScreenRefresh(refresh);

  return { quests, loading, error, refresh, completeQuest };
}

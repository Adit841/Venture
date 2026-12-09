import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getTodayQuests } from '@/db/queries';
import {
  completeBossObjective,
  ensureWeeklyBossState,
  type BossEngineError,
} from '@/game/boss-engine';
import { completeQuest as completeQuestEngine } from '@/game/quest-engine';
import {
  getWorkloadSnapshot,
  type WorkloadSnapshot,
} from '@/game/safety-engine';
import {
  completeSpecialQuestAttempt,
  listAvailableSpecialQuests,
  listSpecialQuestAttempts,
  startSpecialQuestAttempt,
  type SpecialQuestEngineError,
} from '@/game/special-quest-engine';
import type { CompleteQuestInput, CompleteQuestResult } from '@/game/types';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';
import type {
  DailyQuest,
  SpecialQuest,
  SpecialQuestAttempt,
  WeeklyBoss,
} from '@/types/hunter';

export function useQuestBoard() {
  const [quests, setQuests] = useState<DailyQuest[]>([]);
  const [boss, setBoss] = useState<WeeklyBoss | null>(null);
  const [specials, setSpecials] = useState<SpecialQuest[]>([]);
  const [specialAttempts, setSpecialAttempts] = useState<SpecialQuestAttempt[]>([]);
  const [workload, setWorkload] = useState<WorkloadSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const questInflight = useRef(new Set<number>());
  const objectiveInflight = useRef(new Set<number>());
  const specialInflight = useRef(new Set<number>());
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);
      const db = await getDatabase();
      // Sequential writers first — expo-sqlite cannot nest/parallelize transactions
      // on one connection (Promise.all previously raced getTodayQuests + boss ensure).
      const nextQuests = await getTodayQuests(db);
      // getTodayQuests already ensured weekly boss state; reuse that result.
      const nextBoss = await ensureWeeklyBossState(db);
      const nextSpecials = await listAvailableSpecialQuests(db);
      const nextAttempts = await listSpecialQuestAttempts(db);
      const nextWorkload = await getWorkloadSnapshot(db);
      setQuests(nextQuests);
      setBoss(nextBoss);
      setSpecials(nextSpecials);
      setSpecialAttempts(nextAttempts);
      setWorkload(nextWorkload);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quest board');
    } finally {
      setLoading(false);
    }
  }, []);
  const completeQuest = useCallback(
    async (
      questId: number,
      input: CompleteQuestInput = {}
    ): Promise<CompleteQuestResult> => {
      if (questInflight.current.has(questId)) {
        return {
          ok: false,
          code: 'not_pending',
          message: 'Quest completion already in progress',
        };
      }

      questInflight.current.add(questId);
      try {
        const db = await getDatabase();
        const result = await completeQuestEngine(db, questId, input);
        if (result.ok) {
          await refresh();
        }
        return result;
      } finally {
        questInflight.current.delete(questId);
      }
    },
    [refresh]
  );

  const completeObjective = useCallback(
    async (
      progressId: number,
      input: { resultValue?: number; proofSubmission?: string } = {}
    ): Promise<{ ok: true } | BossEngineError> => {
      if (objectiveInflight.current.has(progressId)) {
        return {
          ok: false,
          code: 'objective_not_pending',
          message: 'Objective action already in progress',
        };
      }
      objectiveInflight.current.add(progressId);
      try {
        const db = await getDatabase();
        const result = await completeBossObjective(db, progressId, input);
        if (result.ok) {
          await refresh();
          return { ok: true };
        }
        return result;
      } finally {
        objectiveInflight.current.delete(progressId);
      }
    },
    [refresh]
  );

  const completeSpecial = useCallback(
    async (
      questId: number,
      proofSubmission?: string
    ): Promise<{ ok: true } | SpecialQuestEngineError> => {
      if (specialInflight.current.has(questId)) {
        return {
          ok: false,
          code: 'not_pending',
          message: 'Special quest action already in progress',
        };
      }
      specialInflight.current.add(questId);
      try {
        const db = await getDatabase();
        const started = await startSpecialQuestAttempt(db, questId);
        if (!started.ok) return started;
        const result = await completeSpecialQuestAttempt(db, started.attemptId, {
          proofSubmission,
        });
        if (result.ok) {
          await refresh();
          return { ok: true };
        }
        return result;
      } finally {
        specialInflight.current.delete(questId);
      }
    },
    [refresh]
  );

  useScreenRefresh(refresh);

  const completedCount = quests.filter(
    (q) => q.status === 'completed' || q.status === 'approved'
  ).length;

  const openAttemptFor = useCallback(
    (questId: number) =>
      specialAttempts.find(
        (attempt) =>
          attempt.specialQuestId === questId &&
          (attempt.status === 'pending' || attempt.status === 'awaiting_approval')
      ) ?? null,
    [specialAttempts]
  );

  return {
    quests,
    boss,
    specials,
    workload,
    loading,
    error,
    refresh,
    completeQuest,
    completeObjective,
    completeSpecial,
    openAttemptFor,
    completedCount,
    totalCount: quests.length,
  };
}

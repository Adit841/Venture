import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import {
  getAdminOverview,
  getAllRewards,
  getPendingQuestApprovals,
  getQuestTemplates,
  getRewardRequests,
  resolveRewardRequest,
  setRewardActive,
  verifyAdminPin,
} from '@/db/queries';
import { approveQuest, rejectQuest } from '@/game/quest-engine';
import type { ApproveQuestResult, RejectQuestResult } from '@/game/types';
import type { QuestTemplate, Reward, RewardRequest } from '@/types/hunter';

type Overview = {
  pendingApprovals: number;
  activeRewards: number;
  questTemplates: number;
  weeklyCompletionRate: number;
};

type PendingQuestApproval = Awaited<ReturnType<typeof getPendingQuestApprovals>>[number];

export function useAdmin() {
  const [unlocked, setUnlocked] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [templates, setTemplates] = useState<QuestTemplate[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [requests, setRequests] = useState<RewardRequest[]>([]);
  const [questApprovals, setQuestApprovals] = useState<PendingQuestApproval[]>([]);
  const [loading, setLoading] = useState(false);
  const questApprovalInflight = useRef(new Set<number>());

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const db = await getDatabase();
      const [
        nextOverview,
        nextTemplates,
        nextRewards,
        nextRequests,
        nextQuestApprovals,
      ] = await Promise.all([
        getAdminOverview(db),
        getQuestTemplates(db),
        getAllRewards(db),
        getRewardRequests(db),
        getPendingQuestApprovals(db),
      ]);
      setOverview(nextOverview);
      setTemplates(nextTemplates);
      setRewards(nextRewards);
      setRequests(nextRequests);
      setQuestApprovals(nextQuestApprovals);
    } finally {
      setLoading(false);
    }
  }, []);

  const unlock = useCallback(
    async (pin: string) => {
      const db = await getDatabase();
      const ok = await verifyAdminPin(db, pin);
      if (!ok) {
        setPinError('Invalid PIN');
        setUnlocked(false);
        return false;
      }
      setPinError(null);
      setUnlocked(true);
      await refresh();
      return true;
    },
    [refresh]
  );

  const lock = useCallback(() => {
    setUnlocked(false);
    setPinError(null);
  }, []);

  const toggleReward = useCallback(
    async (rewardId: number, active: boolean) => {
      const db = await getDatabase();
      await setRewardActive(db, rewardId, active);
      await refresh();
    },
    [refresh]
  );

  const resolveRequest = useCallback(
    async (requestId: number, status: 'approved' | 'rejected') => {
      const db = await getDatabase();
      await resolveRewardRequest(db, requestId, status);
      await refresh();
    },
    [refresh]
  );

  const resolveQuestApproval = useCallback(
    async (
      questId: number,
      status: 'approved' | 'rejected'
    ): Promise<ApproveQuestResult | RejectQuestResult> => {
      if (questApprovalInflight.current.has(questId)) {
        return {
          ok: false,
          code: status === 'approved' ? 'approval_not_allowed' : 'rejection_not_allowed',
          message: 'Quest approval already in progress',
        };
      }

      questApprovalInflight.current.add(questId);
      try {
        const db = await getDatabase();
        const result =
          status === 'approved'
            ? await approveQuest(db, questId)
            : await rejectQuest(db, questId);
        if (result.ok) {
          await refresh();
        }
        return result;
      } finally {
        questApprovalInflight.current.delete(questId);
      }
    },
    [refresh]
  );

  useFocusEffect(
    useCallback(() => {
      if (unlocked) {
        void refresh();
      }
    }, [unlocked, refresh])
  );

  return {
    unlocked,
    pinError,
    overview,
    templates,
    rewards,
    requests,
    questApprovals,
    loading,
    unlock,
    lock,
    refresh,
    toggleReward,
    resolveRequest,
    resolveQuestApproval,
  };
}

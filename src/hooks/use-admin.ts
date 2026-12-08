import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import {
  adminApplyShieldToDate,
  getAdminOverview,
  getAdminRestDay,
  getAllRewards,
  getFailedUnshieldedDates,
  getHunterShields,
  getPendingQuestApprovals,
  getQuestTemplates,
  getRewardRequests,
  resolveRewardRequest,
  setRewardActive,
  updateAdminRestDay,
  verifyAdminPin,
} from '@/db/queries';
import type { ApplyShieldResult } from '@/game/daily-rollover-engine';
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
  const [restDay, setRestDay] = useState(7);
  const [shields, setShields] = useState(0);
  const [failedDates, setFailedDates] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const questApprovalInflight = useRef(new Set<number>());
  const shieldInflight = useRef(new Set<string>());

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
        nextRestDay,
        nextShields,
        nextFailedDates,
      ] = await Promise.all([
        getAdminOverview(db),
        getQuestTemplates(db),
        getAllRewards(db),
        getRewardRequests(db),
        getPendingQuestApprovals(db),
        getAdminRestDay(db),
        getHunterShields(db),
        getFailedUnshieldedDates(db),
      ]);
      setOverview(nextOverview);
      setTemplates(nextTemplates);
      setRewards(nextRewards);
      setRequests(nextRequests);
      setQuestApprovals(nextQuestApprovals);
      setRestDay(nextRestDay);
      setShields(nextShields);
      setFailedDates(nextFailedDates);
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

  const saveRestDay = useCallback(
    async (isoWeekday: number) => {
      const db = await getDatabase();
      await updateAdminRestDay(db, isoWeekday);
      setRestDay(isoWeekday);
    },
    []
  );

  const applyShield = useCallback(
    async (date: string): Promise<ApplyShieldResult> => {
      if (shieldInflight.current.has(date)) {
        return {
          ok: false,
          code: 'shield_already_applied',
          message: 'Shield application already in progress',
        };
      }

      shieldInflight.current.add(date);
      try {
        const db = await getDatabase();
        const result = await adminApplyShieldToDate(db, date);
        if (result.ok) {
          await refresh();
        }
        return result;
      } finally {
        shieldInflight.current.delete(date);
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
    restDay,
    shields,
    failedDates,
    loading,
    unlock,
    lock,
    refresh,
    toggleReward,
    resolveRequest,
    resolveQuestApproval,
    saveRestDay,
    applyShield,
  };
}

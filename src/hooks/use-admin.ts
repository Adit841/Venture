import { useCallback, useEffect, useState } from 'react';

import { getDatabase } from '@/db/client';
import {
  getAdminOverview,
  getAllRewards,
  getQuestTemplates,
  getRewardRequests,
  resolveRewardRequest,
  setRewardActive,
  verifyAdminPin,
} from '@/db/queries';
import type { QuestTemplate, Reward, RewardRequest } from '@/types/hunter';

type Overview = {
  pendingApprovals: number;
  activeRewards: number;
  questTemplates: number;
  weeklyCompletionRate: number;
};

export function useAdmin() {
  const [unlocked, setUnlocked] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [templates, setTemplates] = useState<QuestTemplate[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [requests, setRequests] = useState<RewardRequest[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const db = await getDatabase();
      const [nextOverview, nextTemplates, nextRewards, nextRequests] = await Promise.all([
        getAdminOverview(db),
        getQuestTemplates(db),
        getAllRewards(db),
        getRewardRequests(db),
      ]);
      setOverview(nextOverview);
      setTemplates(nextTemplates);
      setRewards(nextRewards);
      setRequests(nextRequests);
    } finally {
      setLoading(false);
    }
  }, []);

  const unlock = useCallback(async (pin: string) => {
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
  }, [refresh]);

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

  useEffect(() => {
    if (unlocked) {
      void refresh();
    }
  }, [unlocked, refresh]);

  return {
    unlocked,
    pinError,
    overview,
    templates,
    rewards,
    requests,
    loading,
    unlock,
    lock,
    refresh,
    toggleReward,
    resolveRequest,
  };
}

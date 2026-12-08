import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getActiveRewards, getHunterGold, getRewardRequests, requestReward } from '@/db/queries';
import type { Reward, RewardRequest } from '@/types/hunter';

export function useRewards() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [requests, setRequests] = useState<RewardRequest[]>([]);
  const [gold, setGold] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const db = await getDatabase();
      const [nextRewards, nextRequests, nextGold] = await Promise.all([
        getActiveRewards(db),
        getRewardRequests(db),
        getHunterGold(db),
      ]);
      setRewards(nextRewards);
      setRequests(nextRequests);
      setGold(nextGold);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shop');
    } finally {
      setLoading(false);
    }
  }, []);

  const request = useCallback(
    async (rewardId: number) => {
      const db = await getDatabase();
      await requestReward(db, rewardId);
      await refresh();
    },
    [refresh]
  );

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  return { rewards, requests, gold, loading, error, refresh, request };
}

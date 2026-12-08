import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import { getActiveRewards, getHunterGold, getRewardRequests } from '@/db/queries';
import { requestReward } from '@/game/reward-engine';
import type { RequestRewardResult } from '@/game/types';
import type { Reward, RewardRequest } from '@/types/hunter';

export function useRewards() {
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [requests, setRequests] = useState<RewardRequest[]>([]);
  const [gold, setGold] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const requestInflight = useRef(new Set<number>());
  const [, setInflightTick] = useState(0);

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

  const isRequestInflight = useCallback((rewardId: number) => {
    return requestInflight.current.has(rewardId);
  }, []);

  const request = useCallback(
    async (rewardId: number): Promise<RequestRewardResult> => {
      if (requestInflight.current.has(rewardId)) {
        return {
          ok: false,
          code: 'request_in_progress',
          message: 'Reward request already in progress',
        };
      }

      requestInflight.current.add(rewardId);
      setInflightTick((value) => value + 1);
      setActionError(null);

      try {
        const db = await getDatabase();
        const result = await requestReward(db, rewardId);
        if (result.ok) {
          await refresh();
        } else {
          setActionError(result.message);
        }
        return result;
      } finally {
        requestInflight.current.delete(rewardId);
        setInflightTick((value) => value + 1);
      }
    },
    [refresh]
  );

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh])
  );

  return {
    rewards,
    requests,
    gold,
    loading,
    error,
    actionError,
    refresh,
    request,
    isRequestInflight,
  };
}

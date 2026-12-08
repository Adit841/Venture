import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { getDatabase } from '@/db/client';
import {
  adminApplyShieldToDate,
  getAdminOverview,
  getAdminRestDay,
  getAllRewards,
  getFailedUnshieldedDates,
  getHunterGold,
  getHunterShields,
  getPendingQuestApprovals,
  getQuestTemplates,
  getRewardRequests,
  updateAdminRestDay,
  verifyAdminPin,
} from '@/db/queries';
import type { ApplyShieldResult } from '@/game/daily-rollover-engine';
import { deleteOwnedProofMedia } from '@/game/proof-media';
import { approveQuest, rejectQuest } from '@/game/quest-engine';
import {
  approveRankTrial,
  getPendingRankTrials,
  getRankProgressSnapshot,
  listRankRequirements,
  rejectRankTrial,
  updateRankRequirement,
  type ApproveRankTrialResult,
  type RankProgressSnapshot,
  type RejectRankTrialResult,
  type UpdateRankRequirementInput,
  type UpdateRankRequirementResult,
} from '@/game/rank-engine';
import {
  createReward,
  resolveRewardRequest,
  setRewardActive,
  updateReward,
} from '@/game/reward-engine';
import type {
  ApproveQuestResult,
  CreateRewardResult,
  RejectQuestInput,
  RejectQuestResult,
  ResolveRewardResult,
  UpdateRewardResult,
} from '@/game/types';
import type {
  QuestTemplate,
  Rank,
  RankRequirement,
  RankTrial,
  Reward,
  RewardRequest,
} from '@/types/hunter';

type Overview = {
  pendingApprovals: number;
  activeRewards: number;
  questTemplates: number;
  weeklyCompletionRate: number;
  hunterGold: number;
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
  const [rankRequirements, setRankRequirements] = useState<RankRequirement[]>([]);
  const [rankTrials, setRankTrials] = useState<RankTrial[]>([]);
  const [rankProgress, setRankProgress] = useState<RankProgressSnapshot | null>(null);
  const [restDay, setRestDay] = useState(7);
  const [shields, setShields] = useState(0);
  const [failedDates, setFailedDates] = useState<string[]>([]);
  const [hunterGold, setHunterGold] = useState(0);
  const [loading, setLoading] = useState(false);
  const [rewardActionError, setRewardActionError] = useState<string | null>(null);
  const [rankActionError, setRankActionError] = useState<string | null>(null);
  const questApprovalInflight = useRef(new Set<number>());
  const rewardResolveInflight = useRef(new Set<number>());
  const rankTrialInflight = useRef(new Set<number>());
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
        nextRankRequirements,
        nextRankTrials,
        nextRankProgress,
        nextRestDay,
        nextShields,
        nextFailedDates,
        nextGold,
      ] = await Promise.all([
        getAdminOverview(db),
        getQuestTemplates(db),
        getAllRewards(db),
        getRewardRequests(db),
        getPendingQuestApprovals(db),
        listRankRequirements(db),
        getPendingRankTrials(db),
        getRankProgressSnapshot(db),
        getAdminRestDay(db),
        getHunterShields(db),
        getFailedUnshieldedDates(db),
        getHunterGold(db),
      ]);
      setOverview(nextOverview);
      setTemplates(nextTemplates);
      setRewards(nextRewards);
      setRequests(nextRequests);
      setQuestApprovals(nextQuestApprovals);
      setRankRequirements(nextRankRequirements);
      setRankTrials(nextRankTrials);
      setRankProgress('ok' in nextRankProgress ? null : nextRankProgress);
      setRestDay(nextRestDay);
      setShields(nextShields);
      setFailedDates(nextFailedDates);
      setHunterGold(nextGold);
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
    setRewardActionError(null);
    setRankActionError(null);
  }, []);

  const toggleReward = useCallback(
    async (rewardId: number, active: boolean): Promise<UpdateRewardResult> => {
      const db = await getDatabase();
      const result = await setRewardActive(db, rewardId, active);
      if (result.ok) {
        setRewardActionError(null);
        await refresh();
      } else {
        setRewardActionError(result.message);
      }
      return result;
    },
    [refresh]
  );

  const addReward = useCallback(
    async (input: { title: string; goldCost: number }): Promise<CreateRewardResult> => {
      const db = await getDatabase();
      const result = await createReward(db, input);
      if (result.ok) {
        setRewardActionError(null);
        await refresh();
      } else {
        setRewardActionError(result.message);
      }
      return result;
    },
    [refresh]
  );

  const editReward = useCallback(
    async (
      rewardId: number,
      input: { title: string; goldCost: number; active: boolean }
    ): Promise<UpdateRewardResult> => {
      const db = await getDatabase();
      const result = await updateReward(db, rewardId, input);
      if (result.ok) {
        setRewardActionError(null);
        await refresh();
      } else {
        setRewardActionError(result.message);
      }
      return result;
    },
    [refresh]
  );

  const resolveRequest = useCallback(
    async (
      requestId: number,
      status: 'approved' | 'rejected'
    ): Promise<ResolveRewardResult> => {
      if (rewardResolveInflight.current.has(requestId)) {
        return {
          ok: false,
          code: 'resolution_in_progress',
          message: 'Reward resolution already in progress',
        };
      }

      rewardResolveInflight.current.add(requestId);
      try {
        const db = await getDatabase();
        const result = await resolveRewardRequest(db, requestId, status);
        if (result.ok) {
          setRewardActionError(null);
          await refresh();
        } else {
          setRewardActionError(result.message);
          if (result.code === 'insufficient_gold') {
            await refresh();
          }
        }
        return result;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to resolve reward request';
        setRewardActionError(message);
        return { ok: false, code: 'deduct_failed', message };
      } finally {
        rewardResolveInflight.current.delete(requestId);
      }
    },
    [refresh]
  );

  const resolveQuestApproval = useCallback(
    async (
      questId: number,
      status: 'approved' | 'rejected',
      options: RejectQuestInput = {}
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
        const pending = questApprovals.find((item) => item.id === questId);
        const previousProofUri = pending?.proofUri ?? null;
        const previousProofType = pending?.proofType ?? null;

        const result =
          status === 'approved'
            ? await approveQuest(db, questId)
            : await rejectQuest(db, questId, options);

        if (result.ok) {
          if (status === 'rejected') {
            await deleteOwnedProofMedia(previousProofUri, previousProofType);
          }
          await refresh();
        }
        return result;
      } finally {
        questApprovalInflight.current.delete(questId);
      }
    },
    [questApprovals, refresh]
  );

  const resolveRankTrial = useCallback(
    async (
      trialId: number,
      status: 'approved' | 'rejected',
      reason?: string
    ): Promise<ApproveRankTrialResult | RejectRankTrialResult> => {
      if (rankTrialInflight.current.has(trialId)) {
        return {
          ok: false,
          code: status === 'approved' ? 'approval_not_allowed' : 'rejection_not_allowed',
          message: 'Rank trial resolution already in progress',
        };
      }

      rankTrialInflight.current.add(trialId);
      try {
        const db = await getDatabase();
        const result =
          status === 'approved'
            ? await approveRankTrial(db, trialId)
            : await rejectRankTrial(db, trialId, reason);
        if (result.ok) {
          setRankActionError(null);
          await refresh();
        } else {
          setRankActionError(result.message);
        }
        return result;
      } finally {
        rankTrialInflight.current.delete(trialId);
      }
    },
    [refresh]
  );

  const saveRankRequirement = useCallback(
    async (
      toRank: Rank,
      input: UpdateRankRequirementInput
    ): Promise<UpdateRankRequirementResult> => {
      const db = await getDatabase();
      const result = await updateRankRequirement(db, toRank, input);
      if (result.ok) {
        setRankActionError(null);
        await refresh();
      } else {
        setRankActionError(result.message);
      }
      return result;
    },
    [refresh]
  );

  const saveRestDay = useCallback(async (isoWeekday: number) => {
    const db = await getDatabase();
    await updateAdminRestDay(db, isoWeekday);
    setRestDay(isoWeekday);
  }, []);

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
    rankRequirements,
    rankTrials,
    rankProgress,
    restDay,
    shields,
    failedDates,
    hunterGold,
    loading,
    rewardActionError,
    rankActionError,
    unlock,
    lock,
    refresh,
    toggleReward,
    addReward,
    editReward,
    resolveRequest,
    resolveQuestApproval,
    resolveRankTrial,
    saveRankRequirement,
    saveRestDay,
    applyShield,
  };
}

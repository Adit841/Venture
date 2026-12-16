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
  isDefaultAdminPin,
  setAdminPin,
  updateAdminRestDay,
  verifyAdminPin,
  type SetAdminPinResult,
} from '@/db/queries';
import { useScreenRefresh } from '@/hooks/use-screen-refresh';
import {
  approveBoss,
  createBossConfig,
  getPendingBossApprovals,
  listBossConfigs,
  listWeeklyBossHistory,
  rejectBoss,
  updateBossConfig,
  type BossEngineError,
  type UpsertBossConfigInput,
} from '@/game/boss-engine';
import {
  ensureDailyRollover,
  getRolloverFreezeState,
  previewRolloverGapResolve,
  recoverClockRollback,
  resolveRolloverGap,
  type ApplyShieldResult,
  type RecoverClockRollbackResult,
  type ResolveRolloverGapResult,
  type RolloverFreezeState,
  type RolloverGapDecision,
} from '@/game/daily-rollover-engine';
import { rolloverActionErrorMessage } from '@/utils/rollover-ui';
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
import type { DailyCaps } from '@/constants/safety';
import {
  createQuestTemplate,
  getDailyCaps,
  setDailyCaps,
  setQuestTemplateActive,
  type CreateQuestTemplateInput,
  type SafetyEngineError,
} from '@/game/safety-engine';
import {
  approveSpecialQuestAttempt,
  createSpecialQuest,
  getPendingSpecialQuestApprovals,
  listSpecialQuestAttempts,
  listSpecialQuests,
  rejectSpecialQuestAttempt,
  setSpecialQuestActive,
  updateSpecialQuest,
  type SpecialQuestEngineError,
  type UpsertSpecialQuestInput,
} from '@/game/special-quest-engine';
import type {
  ApproveQuestResult,
  CreateRewardResult,
  RejectQuestInput,
  RejectQuestResult,
  ResolveRewardResult,
  UpdateRewardResult,
} from '@/game/types';
import type {
  BossConfig,
  QuestTemplate,
  Rank,
  RankRequirement,
  RankTrial,
  Reward,
  RewardRequest,
  SpecialQuest,
  SpecialQuestAttempt,
  WeeklyBoss,
} from '@/types/hunter';

type Overview = {
  pendingApprovals: number;
  activeRewards: number;
  questTemplates: number;
  weeklyCompletionRate: number;
  hunterGold: number;
};

type PendingQuestApproval = Awaited<ReturnType<typeof getPendingQuestApprovals>>[number];
type PendingBossApproval = Awaited<ReturnType<typeof getPendingBossApprovals>>[number];
type PendingSpecialApproval = Awaited<ReturnType<typeof getPendingSpecialQuestApprovals>>[number];

export function useAdmin() {
  const [unlocked, setUnlocked] = useState(false);
  const [needsPinChange, setNeedsPinChange] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [freeze, setFreeze] = useState<RolloverFreezeState | null>(null);
  const [gapPreview, setGapPreview] = useState<{
    deviceDate: string;
    daysAffected: number;
    holdSince: string;
    cursor: string | null;
  } | null>(null);
  const [dateActionError, setDateActionError] = useState<string | null>(null);
  const [dateActionBusy, setDateActionBusy] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [templates, setTemplates] = useState<QuestTemplate[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [requests, setRequests] = useState<RewardRequest[]>([]);
  const [questApprovals, setQuestApprovals] = useState<PendingQuestApproval[]>([]);
  const [bossApprovals, setBossApprovals] = useState<PendingBossApproval[]>([]);
  const [specialApprovals, setSpecialApprovals] = useState<PendingSpecialApproval[]>([]);
  const [bossConfigs, setBossConfigs] = useState<BossConfig[]>([]);
  const [bossHistory, setBossHistory] = useState<WeeklyBoss[]>([]);
  const [specialQuests, setSpecialQuests] = useState<SpecialQuest[]>([]);
  const [specialAttempts, setSpecialAttempts] = useState<SpecialQuestAttempt[]>([]);
  const [rankRequirements, setRankRequirements] = useState<RankRequirement[]>([]);
  const [rankTrials, setRankTrials] = useState<RankTrial[]>([]);
  const [rankProgress, setRankProgress] = useState<RankProgressSnapshot | null>(null);
  const [restDay, setRestDay] = useState(7);
  const [shields, setShields] = useState(0);
  const [failedDates, setFailedDates] = useState<string[]>([]);
  const [hunterGold, setHunterGold] = useState(0);
  const [dailyCaps, setDailyCapsState] = useState<DailyCaps | null>(null);
  const [loading, setLoading] = useState(false);
  const [rewardActionError, setRewardActionError] = useState<string | null>(null);
  const [rankActionError, setRankActionError] = useState<string | null>(null);
  const [bossActionError, setBossActionError] = useState<string | null>(null);
  const [specialActionError, setSpecialActionError] = useState<string | null>(null);
  const [safetyActionError, setSafetyActionError] = useState<string | null>(null);
  const questApprovalInflight = useRef(new Set<number>());
  const rewardResolveInflight = useRef(new Set<number>());
  const rankTrialInflight = useRef(new Set<number>());
  const bossApprovalInflight = useRef(new Set<number>());
  const specialApprovalInflight = useRef(new Set<number>());
  const shieldInflight = useRef(new Set<string>());
  const hasLoadedRef = useRef(false);
  const unlockedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setLoading(true);
    }
    try {
      const db = await getDatabase();
      await ensureDailyRollover(db);
      const nextFreeze = await getRolloverFreezeState(db);
      setFreeze(nextFreeze);
      if (nextFreeze.freezeReason === 'gap_hold') {
        setGapPreview(await previewRolloverGapResolve(db));
      } else {
        setGapPreview(null);
      }

      const [
        nextOverview,
        nextTemplates,
        nextRewards,
        nextRequests,
        nextQuestApprovals,
        nextBossApprovals,
        nextSpecialApprovals,
        nextBossConfigs,
        nextBossHistory,
        nextSpecialQuests,
        nextSpecialAttempts,
        nextRankRequirements,
        nextRankTrials,
        nextRankProgress,
        nextRestDay,
        nextShields,
        nextFailedDates,
        nextGold,
        nextDailyCaps,
      ] = await Promise.all([
        getAdminOverview(db),
        getQuestTemplates(db),
        getAllRewards(db),
        getRewardRequests(db),
        getPendingQuestApprovals(db),
        getPendingBossApprovals(db),
        getPendingSpecialQuestApprovals(db),
        listBossConfigs(db),
        listWeeklyBossHistory(db),
        listSpecialQuests(db),
        listSpecialQuestAttempts(db),
        listRankRequirements(db),
        getPendingRankTrials(db),
        getRankProgressSnapshot(db),
        getAdminRestDay(db),
        getHunterShields(db),
        getFailedUnshieldedDates(db),
        getHunterGold(db),
        getDailyCaps(db),
      ]);
      setOverview(nextOverview);
      setTemplates(nextTemplates);
      setRewards(nextRewards);
      setRequests(nextRequests);
      setQuestApprovals(nextQuestApprovals);
      setBossApprovals(nextBossApprovals);
      setSpecialApprovals(nextSpecialApprovals);
      setBossConfigs(nextBossConfigs);
      setBossHistory(nextBossHistory);
      setSpecialQuests(nextSpecialQuests);
      setSpecialAttempts(nextSpecialAttempts);
      setRankRequirements(nextRankRequirements);
      setRankTrials(nextRankTrials);
      setRankProgress('ok' in nextRankProgress ? null : nextRankProgress);
      setRestDay(nextRestDay);
      setShields(nextShields);
      setFailedDates(nextFailedDates);
      setHunterGold(nextGold);
      setDailyCapsState(nextDailyCaps);
      hasLoadedRef.current = true;
    } finally {
      setLoading(false);
    }
  }, []);

  const unlock = useCallback(
    async (pin: string): Promise<'unlocked' | 'needs_pin_change' | 'invalid'> => {
      const db = await getDatabase();
      const ok = await verifyAdminPin(db, pin);
      if (!ok) {
        setPinError('Invalid PIN');
        setUnlocked(false);
        setNeedsPinChange(false);
        unlockedRef.current = false;
        return 'invalid';
      }

      if (await isDefaultAdminPin(db)) {
        setPinError(null);
        setNeedsPinChange(true);
        setUnlocked(false);
        unlockedRef.current = false;
        return 'needs_pin_change';
      }

      setPinError(null);
      setNeedsPinChange(false);
      setUnlocked(true);
      unlockedRef.current = true;
      await refresh();
      return 'unlocked';
    },
    [refresh]
  );

  const changeAdminPin = useCallback(
    async (nextPin: string, confirmPin: string): Promise<SetAdminPinResult> => {
      if (nextPin.trim() !== confirmPin.trim()) {
        const mismatch = { ok: false as const, message: 'New PIN and confirmation do not match.' };
        setPinError(mismatch.message);
        return mismatch;
      }
      const db = await getDatabase();
      const result = await setAdminPin(db, nextPin);
      if (!result.ok) {
        setPinError(result.message);
        return result;
      }
      setPinError(null);
      setNeedsPinChange(false);
      setUnlocked(true);
      unlockedRef.current = true;
      await refresh();
      return result;
    },
    [refresh]
  );

  const lock = useCallback(() => {
    setUnlocked(false);
    setNeedsPinChange(false);
    unlockedRef.current = false;
    setPinError(null);
    setDateActionError(null);
    setRewardActionError(null);
    setRankActionError(null);
    setBossActionError(null);
    setSpecialActionError(null);
    setSafetyActionError(null);
  }, []);

  const resolveDateGap = useCallback(
    async (input: {
      decision: RolloverGapDecision;
      pin: string;
      deviceDateConfirmed: boolean;
    }): Promise<ResolveRolloverGapResult> => {
      if (dateActionBusy) {
        return {
          ok: false,
          code: 'no_hold',
          message: 'Another date action is already running.',
        };
      }
      setDateActionBusy(true);
      setDateActionError(null);
      try {
        const db = await getDatabase();
        if (await isDefaultAdminPin(db)) {
          const blocked = {
            ok: false as const,
            code: 'pin_required' as const,
            message: 'Change the default PIN 1234 before reviewing dates.',
          };
          setDateActionError(blocked.message);
          return blocked;
        }
        const pinOk = await verifyAdminPin(db, input.pin);
        if (!pinOk) {
          const invalid = {
            ok: false as const,
            code: 'pin_required' as const,
            message: 'Invalid Admin PIN.',
          };
          setDateActionError(invalid.message);
          return invalid;
        }
        const result = await resolveRolloverGap(db, {
          decision: input.decision,
          pinConfirmed: true,
          deviceDateConfirmed: input.deviceDateConfirmed,
        });
        if (!result.ok) {
          setDateActionError(rolloverActionErrorMessage(result.code, result.message));
          return result;
        }
        setDateActionError(null);
        await refresh();
        return result;
      } finally {
        setDateActionBusy(false);
      }
    },
    [dateActionBusy, refresh]
  );

  const recoverDeviceDate = useCallback(
    async (input: {
      pin: string;
      deviceDateConfirmed: boolean;
    }): Promise<RecoverClockRollbackResult> => {
      if (dateActionBusy) {
        return {
          ok: false,
          code: 'not_rollback',
          message: 'Another date action is already running.',
        };
      }
      setDateActionBusy(true);
      setDateActionError(null);
      try {
        const db = await getDatabase();
        if (await isDefaultAdminPin(db)) {
          const blocked = {
            ok: false as const,
            code: 'pin_required' as const,
            message: 'Change the default PIN 1234 before recovering the date.',
          };
          setDateActionError(blocked.message);
          return blocked;
        }
        const pinOk = await verifyAdminPin(db, input.pin);
        if (!pinOk) {
          const invalid = {
            ok: false as const,
            code: 'pin_required' as const,
            message: 'Invalid Admin PIN.',
          };
          setDateActionError(invalid.message);
          return invalid;
        }
        const result = await recoverClockRollback(db, {
          pinConfirmed: true,
          deviceDateConfirmed: input.deviceDateConfirmed,
        });
        if (!result.ok) {
          setDateActionError(rolloverActionErrorMessage(result.code, result.message));
          return result;
        }
        setDateActionError(null);
        await refresh();
        return result;
      } finally {
        setDateActionBusy(false);
      }
    },
    [dateActionBusy, refresh]
  );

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

  const resolveBossApproval = useCallback(
    async (
      bossId: number,
      status: 'approved' | 'rejected',
      reason?: string
    ): Promise<{ ok: true } | BossEngineError> => {
      if (bossApprovalInflight.current.has(bossId)) {
        return {
          ok: false,
          code: status === 'approved' ? 'approval_not_allowed' : 'rejection_not_allowed',
          message: 'Boss approval already in progress',
        };
      }
      bossApprovalInflight.current.add(bossId);
      try {
        const db = await getDatabase();
        const result =
          status === 'approved' ? await approveBoss(db, bossId) : await rejectBoss(db, bossId, reason);
        if (result.ok) {
          setBossActionError(null);
          await refresh();
          return { ok: true };
        }
        setBossActionError(result.message);
        return result;
      } finally {
        bossApprovalInflight.current.delete(bossId);
      }
    },
    [refresh]
  );

  const resolveSpecialApproval = useCallback(
    async (
      attemptId: number,
      status: 'approved' | 'rejected',
      reason?: string
    ): Promise<{ ok: true } | SpecialQuestEngineError> => {
      if (specialApprovalInflight.current.has(attemptId)) {
        return {
          ok: false,
          code: status === 'approved' ? 'approval_not_allowed' : 'rejection_not_allowed',
          message: 'Special approval already in progress',
        };
      }
      specialApprovalInflight.current.add(attemptId);
      try {
        const db = await getDatabase();
        const pending = specialApprovals.find((item) => item.id === attemptId);
        const result =
          status === 'approved'
            ? await approveSpecialQuestAttempt(db, attemptId)
            : await rejectSpecialQuestAttempt(db, attemptId, reason);
        if (result.ok) {
          if (status === 'rejected') {
            await deleteOwnedProofMedia(pending?.proofUri ?? null, pending?.proofType ?? null);
          }
          setSpecialActionError(null);
          await refresh();
          return { ok: true };
        }
        setSpecialActionError(result.message);
        return result;
      } finally {
        specialApprovalInflight.current.delete(attemptId);
      }
    },
    [refresh, specialApprovals]
  );

  const saveBossConfig = useCallback(
    async (
      input: UpsertBossConfigInput,
      configId?: number
    ): Promise<{ ok: true; configId: number } | BossEngineError> => {
      const db = await getDatabase();
      const result =
        configId != null
          ? await updateBossConfig(db, configId, input)
          : await createBossConfig(db, input);
      if (result.ok) {
        setBossActionError(null);
        await refresh();
        return { ok: true, configId: result.configId };
      }
      setBossActionError(result.message);
      return result;
    },
    [refresh]
  );

  const saveSpecialQuest = useCallback(
    async (
      input: UpsertSpecialQuestInput,
      questId?: number
    ): Promise<{ ok: true; questId: number } | SpecialQuestEngineError> => {
      const db = await getDatabase();
      const result =
        questId != null
          ? await updateSpecialQuest(db, questId, input)
          : await createSpecialQuest(db, input);
      if (result.ok) {
        setSpecialActionError(null);
        await refresh();
        return { ok: true, questId: result.questId };
      }
      setSpecialActionError(result.message);
      return result;
    },
    [refresh]
  );

  const toggleSpecialQuest = useCallback(
    async (questId: number, active: boolean) => {
      const db = await getDatabase();
      const result = await setSpecialQuestActive(db, questId, active);
      if (result.ok) {
        setSpecialActionError(null);
        await refresh();
      } else {
        setSpecialActionError(result.message);
      }
      return result;
    },
    [refresh]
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
    try {
      const db = await getDatabase();
      await updateAdminRestDay(db, isoWeekday);
      setRestDay(isoWeekday);
      setSafetyActionError(null);
    } catch (error) {
      setSafetyActionError(
        error instanceof Error ? error.message : 'Failed to save rest day'
      );
    }
  }, []);

  const saveDailyCaps = useCallback(
    async (input: {
      maxPhysicalQuestsPerDay: number;
      maxExerciseMinutesPerDay: number;
    }): Promise<{ ok: true; caps: DailyCaps } | SafetyEngineError> => {
      const db = await getDatabase();
      const result = await setDailyCaps(db, input);
      if (result.ok) {
        setSafetyActionError(null);
        setDailyCapsState(result.caps);
        await refresh();
        return { ok: true, caps: result.caps };
      }
      setSafetyActionError(result.message);
      return result;
    },
    [refresh]
  );

  const addQuestTemplate = useCallback(
    async (
      input: CreateQuestTemplateInput
    ): Promise<{ ok: true; templateId: number } | SafetyEngineError> => {
      const db = await getDatabase();
      const result = await createQuestTemplate(db, input);
      if (result.ok) {
        setSafetyActionError(null);
        await refresh();
        return { ok: true, templateId: result.templateId };
      }
      setSafetyActionError(result.message);
      return result;
    },
    [refresh]
  );

  const toggleQuestTemplate = useCallback(
    async (templateId: number, active: boolean) => {
      const db = await getDatabase();
      const result = await setQuestTemplateActive(db, templateId, active);
      if (result.ok) {
        setSafetyActionError(null);
        await refresh();
      } else {
        setSafetyActionError(result.message);
      }
      return result;
    },
    [refresh]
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

  useScreenRefresh(
    useCallback(() => {
      if (unlockedRef.current) {
        void refresh();
      }
    }, [refresh])
  );

  return {
    unlocked,
    needsPinChange,
    pinError,
    freeze,
    gapPreview,
    dateActionError,
    dateActionBusy,
    overview,
    templates,
    rewards,
    requests,
    questApprovals,
    bossApprovals,
    specialApprovals,
    bossConfigs,
    bossHistory,
    specialQuests,
    specialAttempts,
    rankRequirements,
    rankTrials,
    rankProgress,
    restDay,
    shields,
    failedDates,
    hunterGold,
    dailyCaps,
    loading,
    rewardActionError,
    rankActionError,
    bossActionError,
    specialActionError,
    safetyActionError,
    unlock,
    changeAdminPin,
    lock,
    refresh,
    resolveDateGap,
    recoverDeviceDate,
    toggleReward,
    addReward,
    editReward,
    resolveRequest,
    resolveQuestApproval,
    resolveBossApproval,
    resolveSpecialApproval,
    saveBossConfig,
    saveSpecialQuest,
    toggleSpecialQuest,
    addQuestTemplate,
    toggleQuestTemplate,
    resolveRankTrial,
    saveRankRequirement,
    saveRestDay,
    saveDailyCaps,
    applyShield,
  };
}

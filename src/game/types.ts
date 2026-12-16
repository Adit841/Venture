import type { StatKey } from '@/constants/game';
import type { ProofType, QuestStatus, Stats } from '@/types/hunter';

export type StatRewardMap = Partial<Record<StatKey, number>>;

export type XpApplyResult = {
  level: number;
  xp: number;
  levelsGained: number;
};

export type QuestRewardsAwarded = {
  xp: number;
  gold: number;
  stats: StatRewardMap;
  levelBefore: number;
  levelAfter: number;
  xpAfter: number;
  levelsGained: number;
  statsAfter: Pick<Stats, StatKey>;
};

export type CompleteQuestInput = {
  /** Caller must confirm the timer finished when the quest requires one. */
  timerCompleted?: boolean;
  /** Non-empty proof content/URI when proofType is photo, video, or note. */
  proofSubmission?: string;
};

export type QuestEngineErrorCode =
  | 'quest_not_found'
  | 'not_pending'
  | 'timer_not_completed'
  | 'proof_missing'
  | 'invalid_stat_rewards'
  | 'invalid_quest_rewards'
  | 'hunter_not_found'
  | 'approval_not_allowed'
  | 'rejection_not_allowed'
  | 'claim_failed'
  | 'frozen'
  | 'date_closed';

export type QuestEngineError = {
  ok: false;
  code: QuestEngineErrorCode;
  message: string;
  status?: QuestStatus;
};

export type CompleteQuestSuccess =
  | {
      ok: true;
      kind: 'completed';
      questId: number;
      rewards: QuestRewardsAwarded;
    }
  | {
      ok: true;
      kind: 'awaiting_approval';
      questId: number;
      proofUri: string;
    };

export type CompleteQuestResult = CompleteQuestSuccess | QuestEngineError;

export type ApproveQuestSuccess = {
  ok: true;
  kind: 'approved';
  questId: number;
  rewards: QuestRewardsAwarded;
};

export type ApproveQuestResult = ApproveQuestSuccess | QuestEngineError;

export type RejectQuestInput = {
  /** Optional parent note shown to the hunter after rejection. */
  reason?: string;
};

export type RejectQuestSuccess = {
  ok: true;
  kind: 'rejected';
  questId: number;
  /**
   * Cleared on reject so retries cannot reuse stale proof.
   * Always null after a successful rejection.
   */
  proofUri: null;
  rejectionReason: string | null;
};

export type RejectQuestResult = RejectQuestSuccess | QuestEngineError;

export type PendingQuestApproval = {
  id: number;
  title: string;
  date: string;
  /** Quest calendar date (YYYY-MM-DD). */
  proofUri: string | null;
  proofType: ProofType;
  /** ISO timestamp when the hunter submitted proof; null if unknown. */
  submittedAt: string | null;
  xp: number;
  gold: number;
  category: string;
};

export type RewardEngineErrorCode =
  | 'reward_not_found'
  | 'reward_inactive'
  | 'invalid_reward_price'
  | 'invalid_reward_title'
  | 'request_not_found'
  | 'request_in_progress'
  | 'resolution_not_allowed'
  | 'resolution_in_progress'
  | 'insufficient_gold'
  | 'hunter_not_found'
  | 'deduct_failed';

export type RewardEngineError = {
  ok: false;
  code: RewardEngineErrorCode;
  message: string;
};

export type RequestRewardSuccess = {
  ok: true;
  kind: 'requested';
  requestId: number;
  rewardId: number;
  rewardTitle: string;
  goldCost: number;
};

export type RequestRewardResult = RequestRewardSuccess | RewardEngineError;

export type ApproveRewardSuccess = {
  ok: true;
  kind: 'approved';
  requestId: number;
  goldCost: number;
  goldBefore: number;
  goldAfter: number;
};

export type RejectRewardSuccess = {
  ok: true;
  kind: 'rejected';
  requestId: number;
};

export type ResolveRewardResult =
  | ApproveRewardSuccess
  | RejectRewardSuccess
  | RewardEngineError;

export type CreateRewardSuccess = {
  ok: true;
  kind: 'created';
  rewardId: number;
  title: string;
  goldCost: number;
};

export type UpdateRewardSuccess = {
  ok: true;
  kind: 'updated';
  rewardId: number;
  title: string;
  goldCost: number;
  active: boolean;
};

export type CreateRewardResult = CreateRewardSuccess | RewardEngineError;
export type UpdateRewardResult = UpdateRewardSuccess | RewardEngineError;

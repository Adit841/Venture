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
  | 'claim_failed';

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

export type RejectQuestSuccess = {
  ok: true;
  kind: 'rejected';
  questId: number;
  /** Previous proof is preserved when present. */
  proofUri: string | null;
};

export type RejectQuestResult = RejectQuestSuccess | QuestEngineError;

export type PendingQuestApproval = {
  id: number;
  title: string;
  date: string;
  proofUri: string | null;
  proofType: ProofType;
  xp: number;
  gold: number;
  category: string;
};

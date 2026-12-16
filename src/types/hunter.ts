export type Rank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

export type RankTrialType = 'reps' | 'duration' | 'quest' | 'custom';

export type RankTrialStatus = 'awaiting_approval' | 'approved' | 'rejected';

/** Hunter-facing trial status for the next rank step. */
export type RankTrialUiStatus =
  | 'locked'
  | 'eligible'
  | 'submitted'
  | 'rejected'
  | 'max';

export type RankRequirement = {
  toRank: Rank;
  minLevel: number;
  trialType: RankTrialType;
  benchmarkValue: number | null;
  benchmarkUnit: string;
  instructions: string;
  questTemplateId: number | null;
  sortOrder: number;
  active: boolean;
};

export type RankTrial = {
  id: number;
  fromRank: Rank;
  toRank: Rank;
  status: RankTrialStatus;
  note: string | null;
  resultValue: number | null;
  submittedAt: string;
  resolvedAt: string | null;
  rejectionReason: string | null;
  /**
   * Snapshotted requirement fields at submission time.
   * Parent review and approval semantics use these — not the live catalogue.
   */
  requirementTrialType: RankTrialType | null;
  requirementMinLevel: number | null;
  requirementBenchmarkValue: number | null;
  requirementBenchmarkUnit: string | null;
  requirementInstructions: string | null;
  requirementQuestTemplateId: number | null;
};

export type QuestCategory = 'physical' | 'intelligence' | 'discipline';

export type QuestStatus = 'pending' | 'completed' | 'awaiting_approval' | 'approved' | 'missed';

export type ProofType = 'none' | 'photo' | 'video' | 'note';

export type RewardRequestStatus = 'requested' | 'approved' | 'rejected';

export type Hunter = {
  id: number;
  name: string;
  level: number;
  xp: number;
  gold: number;
  rank: Rank;
  title: string;
  streak: number;
  longestStreak: number;
  shields: number;
};

export type Stats = {
  hunterId: number;
  str: number;
  agi: number;
  vit: number;
  int: number;
  discipline: number;
};

export type QuestTemplate = {
  id: number;
  title: string;
  description: string;
  category: QuestCategory;
  statRewards: string;
  xp: number;
  gold: number;
  targetValue: number;
  unit: string;
  timerSeconds: number | null;
  proofType: ProofType;
  dailyCap: number | null;
  active: boolean;
};

export type QuestInstance = {
  id: number;
  templateId: number;
  date: string;
  status: QuestStatus;
  proofUri: string | null;
  completedAt: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
};

/** Joined daily quest row for UI. */
export type DailyQuest = {
  id: number;
  templateId: number;
  date: string;
  status: QuestStatus;
  title: string;
  description: string;
  category: QuestCategory;
  xp: number;
  gold: number;
  targetValue: number;
  unit: string;
  timerSeconds: number | null;
  proofType: ProofType;
  /** Cleared after a successful resubmission; may be set after parent rejection. */
  rejectionReason: string | null;
};

export type Settings = {
  id: number;
  adminPinHash: string | null;
  /** ISO weekday 1–7 (Monday–Sunday). */
  restDay: number;
  notificationTime: string;
  dailyCaps: string;
  /** Last acknowledged local date for daily rollover; null until first run. */
  lastRolloverDate: string | null;
};

export type DailyOutcome = {
  date: string;
  outcome: 'success' | 'failed' | 'rest' | 'excused';
  shieldApplied: boolean;
  updatedAt: string;
};

export type StatusSnapshot = {
  hunter: Hunter;
  stats: Stats;
  todayCompleted: number;
  todayTotal: number;
  xpToNextLevel: number;
  rankProgress: {
    nextRank: Rank | null;
    nextMinLevel: number | null;
    trialUiStatus: RankTrialUiStatus;
    instructions: string | null;
    trialType: RankTrialType | null;
    benchmarkValue: number | null;
    benchmarkUnit: string | null;
    rejectionReason: string | null;
    activeTrialId: number | null;
  };
};

export type QuestLogEntry = DailyQuest & {
  completedAt: string | null;
};

/** Stored row status for weekly_boss instances. */
export type WeeklyBossStatus =
  | QuestStatus
  | 'defeated'
  | 'active'
  | 'expired';

/** Derived lifecycle for hunter UI (not always equal to stored status). */
export type BossLifecycleState =
  | 'upcoming'
  | 'active'
  | 'awaiting_approval'
  | 'completed'
  | 'expired';

export type BossObjectiveType = 'quest_template' | 'benchmark' | 'custom';

export type BossObjectiveStatus =
  | 'pending'
  | 'completed'
  | 'awaiting_approval'
  | 'approved';

export type BossObjective = {
  id: number;
  bossConfigId: number;
  sortOrder: number;
  title: string;
  description: string;
  objectiveType: BossObjectiveType;
  questTemplateId: number | null;
  benchmarkValue: number | null;
  benchmarkUnit: string;
  targetCount: number;
};

export type BossConfig = {
  id: number;
  weekStart: string;
  title: string;
  description: string;
  icon: string | null;
  startDate: string;
  endDate: string;
  xp: number;
  gold: number;
  statRewards: string;
  requiresApproval: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  objectives: BossObjective[];
};

export type BossObjectiveProgress = {
  id: number;
  bossId: number;
  objectiveId: number | null;
  sortOrder: number;
  title: string;
  description: string;
  objectiveType: BossObjectiveType;
  questTemplateId: number | null;
  benchmarkValue: number | null;
  benchmarkUnit: string;
  targetCount: number;
  status: BossObjectiveStatus;
  progressValue: number;
  proofUri: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
};

export type WeeklyBoss = {
  id: number;
  weekStart: string;
  title: string;
  description: string;
  icon: string | null;
  target: number;
  xp: number;
  gold: number;
  statRewards: string;
  startDate: string;
  endDate: string;
  requiresApproval: boolean;
  status: WeeklyBossStatus;
  rewardsClaimed: boolean;
  completedAt: string | null;
  proofUri: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
  bossConfigId: number | null;
  /** Derived from local today vs dates/status. */
  lifecycle: BossLifecycleState;
  objectivesCompleted: number;
  objectivesTotal: number;
  progressPercent: number;
  objectives: BossObjectiveProgress[];
};

export type SpecialQuestAvailability = 'one_time' | 'limited';

export type SpecialQuestUiState = 'active' | 'completed' | 'expired' | 'inactive';

export type SpecialQuestAttemptStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'completed'
  | 'approved';

export type SpecialQuest = {
  id: number;
  title: string;
  description: string;
  startDate: string | null;
  endDate: string | null;
  xp: number;
  gold: number;
  statRewards: string;
  proofType: ProofType;
  requiresApproval: boolean;
  maxCompletions: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  completionCount: number;
  uiState: SpecialQuestUiState;
};

export type SpecialQuestAttempt = {
  id: number;
  specialQuestId: number;
  title: string;
  description: string;
  xp: number;
  gold: number;
  statRewards: string;
  proofType: ProofType;
  requiresApproval: boolean;
  status: SpecialQuestAttemptStatus;
  proofUri: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  rewardsClaimed: boolean;
  createdAt: string;
};

export type QuestLogTab = 'daily' | 'boss' | 'special';

export type Reward = {
  id: number;
  title: string;
  goldCost: number;
  active: boolean;
};

export type RewardRequest = {
  id: number;
  rewardId: number;
  /** Snapshotted title at request time — not live catalogue title. */
  rewardTitle: string;
  /** Snapshotted Gold cost at request time — not live catalogue price. */
  goldCost: number;
  status: RewardRequestStatus;
  createdAt: string;
  /** Set when approved or rejected; null while pending. */
  resolvedAt: string | null;
};

export type PersonalBest = {
  exercise: string;
  value: number;
  date: string;
  unit: string;
};

export type StatPoint = {
  label: string;
  str: number;
  agi: number;
  vit: number;
  int: number;
  discipline: number;
};

export type ProgressSnapshot = {
  hunter: Hunter;
  stats: Stats;
  personalBests: PersonalBest[];
  weeklyCompletionRate: number;
  totalXpEarned: number;
  statHistory: StatPoint[];
};

export type AdminPanel =
  | 'overview'
  | 'quests'
  | 'bosses'
  | 'special'
  | 'rewards'
  | 'approvals'
  | 'ranks'
  | 'date'
  | 'settings';

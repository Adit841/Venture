export type Rank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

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
};

export type QuestInstance = {
  id: number;
  templateId: number;
  date: string;
  status: QuestStatus;
  proofUri: string | null;
  completedAt: string | null;
};

export type Settings = {
  id: number;
  adminPinHash: string | null;
  restDay: number;
  notificationTime: string;
  dailyCaps: string;
};

export type StatusSnapshot = {
  hunter: Hunter;
  stats: Stats;
  todayCompleted: number;
  todayTotal: number;
  xpToNextLevel: number;
};

import type { Rank } from '@/types/hunter';

/** XP needed to go from `level` to `level + 1`. Spec: 100 + 50 * level */
export function xpRequiredForLevel(level: number): number {
  return 100 + 50 * level;
}

export const RANK_ORDER: Rank[] = ['E', 'D', 'C', 'B', 'A', 'S'];

export const STAT_KEYS = ['str', 'agi', 'vit', 'int', 'discipline'] as const;

export type StatKey = (typeof STAT_KEYS)[number];

export const STAT_LABELS: Record<StatKey, string> = {
  str: 'STRENGTH',
  agi: 'AGILITY',
  vit: 'VITALITY',
  int: 'INTELLIGENCE',
  discipline: 'DISCIPLINE',
};

export const DEFAULT_HUNTER_NAME = 'Hunter';
/** Display title for starting rank E — keep in sync with RANK_TITLES. */
export const DEFAULT_TITLE = 'Recruit';
export const DEFAULT_RANK: Rank = 'E';

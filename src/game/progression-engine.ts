import { STAT_KEYS, xpRequiredForLevel, type StatKey } from '@/constants/game';

import type { StatRewardMap, XpApplyResult } from '@/game/types';

/**
 * Apply awarded XP toward the current level bar.
 * `xp` is progress toward the next level, not lifetime XP.
 * Overflow carries forward and may grant multiple levels.
 * Never decreases level or XP. Does not change rank.
 */
export function applyXpGain(level: number, xp: number, awardedXp: number): XpApplyResult {
  const safeLevel = Math.max(1, Math.floor(level));
  const safeXp = Math.max(0, Math.floor(xp));
  const gain = Math.max(0, Math.floor(awardedXp));

  let nextLevel = safeLevel;
  let nextXp = safeXp + gain;
  let levelsGained = 0;

  // Guard against malformed thresholds while allowing multi-level jumps.
  let guard = 0;
  while (guard < 10_000) {
    const needed = xpRequiredForLevel(nextLevel);
    if (needed <= 0 || nextXp < needed) {
      break;
    }
    nextXp -= needed;
    nextLevel += 1;
    levelsGained += 1;
    guard += 1;
  }

  return {
    level: nextLevel,
    xp: nextXp,
    levelsGained,
  };
}

export type ParseStatRewardsResult =
  | { ok: true; rewards: StatRewardMap }
  | { ok: false; message: string };

export type ParseQuestPayoutResult =
  | { ok: true; xp: number; gold: number }
  | { ok: false; message: string };

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Validate template XP and Gold before any hunter write.
 * Rejects negatives, floats, NaN, and non-numbers instead of silently clamping.
 */
export function parseQuestPayout(xp: unknown, gold: unknown): ParseQuestPayoutResult {
  if (!isNonNegativeInteger(xp)) {
    return { ok: false, message: 'quest XP must be a non-negative integer' };
  }
  if (!isNonNegativeInteger(gold)) {
    return { ok: false, message: 'quest Gold must be a non-negative integer' };
  }
  return { ok: true, xp, gold };
}

/**
 * Parse `quest_template.stat_rewards` JSON safely.
 * Only known keys with non-negative integer values are accepted.
 */
export function parseStatRewards(raw: string): ParseStatRewardsResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: 'stat_rewards is not valid JSON' };
  }

  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: 'stat_rewards must be a JSON object' };
  }

  const rewards: StatRewardMap = {};
  const allowed = new Set<string>(STAT_KEYS);

  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!allowed.has(key)) {
      return { ok: false, message: `unsupported stat reward key: ${key}` };
    }
    if (!isNonNegativeInteger(value)) {
      return {
        ok: false,
        message: `stat reward "${key}" must be a non-negative integer`,
      };
    }
    if (value > 0) {
      rewards[key as StatKey] = value;
    }
  }

  return { ok: true, rewards };
}

/** Map TypeScript stat keys to SQLite `stats` columns (`int` → `intel`). */
export function statKeyToColumn(key: StatKey): string {
  return key === 'int' ? 'intel' : key;
}

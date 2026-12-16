import {
  addLocalDays,
  compareLocalDates,
  eachLocalDateInclusive,
  getPreviousLocalDate,
} from '@/utils/local-date';

/** Persisted daily outcome kinds. */
export type DayOutcomeKind = 'success' | 'failed' | 'rest' | 'excused';

/** Auto-process gaps of this many days or fewer; larger gaps require parent PIN. */
export const MAX_AUTO_ROLLOVER_GAP_DAYS = 2;

export type DayOutcomeRecord = {
  date: string;
  outcome: DayOutcomeKind;
  shieldApplied: boolean;
};

/**
 * Locked rules:
 * - Rest day → neutral (`rest`)
 * - No instances on an active day → `failed`
 * - Success only when every instance is `completed` or `approved`
 * - Any `awaiting_approval`, `pending`, or `missed` prevents success
 */
export function evaluateDayOutcome(input: {
  isRestDay: boolean;
  statuses: readonly string[];
}): DayOutcomeKind {
  if (input.isRestDay) {
    return 'rest';
  }

  if (input.statuses.length === 0) {
    return 'failed';
  }

  const allSuccessful = input.statuses.every(
    (status) => status === 'completed' || status === 'approved'
  );
  return allSuccessful ? 'success' : 'failed';
}

/**
 * Current streak: walk newest → oldest.
 * Rest, excused, and shield-protected failures are skipped (no increment, no reset).
 * Unprotected failure stops the chain.
 *
 * Longest streak: forward scan with the same bridging rules.
 */
export function computeStreakFromOutcomes(records: readonly DayOutcomeRecord[]): {
  streak: number;
  longest: number;
} {
  const sorted = [...records].sort((a, b) => compareLocalDates(a.date, b.date));

  let longest = 0;
  let run = 0;
  for (const row of sorted) {
    if (isNeutralBridge(row)) {
      continue;
    }
    if (row.outcome === 'success') {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let streak = 0;
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const row = sorted[i];
    if (isNeutralBridge(row)) {
      continue;
    }
    if (row.outcome === 'success') {
      streak += 1;
      continue;
    }
    break;
  }

  return { streak, longest };
}

function isNeutralBridge(row: DayOutcomeRecord): boolean {
  return (
    row.outcome === 'rest' ||
    row.outcome === 'excused' ||
    (row.outcome === 'failed' && row.shieldApplied)
  );
}

/**
 * How many local calendar days `today` is ahead of `cursor`.
 * Same day → 0; cursor+1 → 1; cursor+3 → 3.
 */
export function localDateGapDays(cursor: string, today: string): number {
  if (compareLocalDates(today, cursor) <= 0) {
    return 0;
  }
  let gap = 0;
  let walk = cursor;
  while (compareLocalDates(walk, today) < 0) {
    walk = addLocalDays(walk, 1);
    gap += 1;
    if (gap > 100_000) {
      break;
    }
  }
  return gap;
}

/**
 * Dates to close when advancing the rollover cursor.
 *
 * Cursor stores the last acknowledged local "today" after a successful run
 * (initialized to today with no processing). When the calendar moves forward,
 * every date from the previous cursor through yesterday inclusive is closed.
 */
export function datesToProcessForRollover(cursor: string, today: string): string[] {
  if (compareLocalDates(today, cursor) <= 0) {
    return [];
  }
  const yesterday = getPreviousLocalDate(today);
  return eachLocalDateInclusive(cursor, yesterday);
}

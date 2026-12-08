import {
  compareLocalDates,
  eachLocalDateInclusive,
  getPreviousLocalDate,
} from '@/utils/local-date';

/** Persisted daily outcome kinds. */
export type DayOutcomeKind = 'success' | 'failed' | 'rest';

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
 * Rest and shield-protected failures are skipped (no increment, no reset).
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
  return row.outcome === 'rest' || (row.outcome === 'failed' && row.shieldApplied);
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

/**
 * Canonical quest_instance selection for migration dedupe on (template_id, date).
 *
 * Prefer meaningful progress over lowest ID:
 * approved > completed > awaiting_approval > missed > pending
 * Then prefer rows with proof, then with completion timestamps.
 * Merge proof_uri / completed_at from siblings onto the winner before deletes.
 */

export type QuestInstanceDedupeRow = {
  id: number;
  template_id: number;
  date: string;
  status: string;
  proof_uri: string | null;
  completed_at: string | null;
};

export type QuestInstanceCanonicalPlan = {
  templateId: number;
  date: string;
  keepId: number;
  deleteIds: number[];
  /** Final fields to write onto the kept row (may absorb sibling proof/timestamps). */
  merged: {
    status: string;
    proofUri: string | null;
    completedAt: string | null;
  };
};

const STATUS_RANK: Record<string, number> = {
  approved: 5,
  completed: 4,
  awaiting_approval: 3,
  missed: 2,
  pending: 1,
};

export function questStatusRank(status: string): number {
  return STATUS_RANK[status] ?? 0;
}

function hasText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Prefer earlier ISO timestamps; nulls sort last. */
function earlierTimestamp(a: string | null, b: string | null): string | null {
  if (!hasText(a)) return hasText(b) ? b : null;
  if (!hasText(b)) return a;
  return a! <= b! ? a : b;
}

/**
 * Compare two rows for canonical preference.
 * Returns < 0 if `a` should win, > 0 if `b` should win.
 */
export function compareQuestInstanceMeaning(
  a: QuestInstanceDedupeRow,
  b: QuestInstanceDedupeRow
): number {
  const rankDiff = questStatusRank(b.status) - questStatusRank(a.status);
  if (rankDiff !== 0) return rankDiff;

  const proofDiff = Number(hasText(b.proof_uri)) - Number(hasText(a.proof_uri));
  if (proofDiff !== 0) return proofDiff;

  const completedDiff =
    Number(hasText(b.completed_at)) - Number(hasText(a.completed_at));
  if (completedDiff !== 0) return completedDiff;

  if (hasText(a.completed_at) && hasText(b.completed_at) && a.completed_at !== b.completed_at) {
    // Same status + both completed: keep the earlier completion event.
    return a.completed_at! < b.completed_at! ? -1 : 1;
  }

  // Deterministic tie-break: lower id.
  return a.id - b.id;
}

export function pickCanonicalQuestInstance(
  rows: QuestInstanceDedupeRow[]
): QuestInstanceDedupeRow {
  if (rows.length === 0) {
    throw new Error('pickCanonicalQuestInstance requires at least one row');
  }

  let winner = rows[0];
  for (let i = 1; i < rows.length; i += 1) {
    if (compareQuestInstanceMeaning(rows[i], winner) < 0) {
      winner = rows[i];
    }
  }
  return winner;
}

function mergeProofUri(rows: QuestInstanceDedupeRow[], winner: QuestInstanceDedupeRow): string | null {
  if (hasText(winner.proof_uri)) return winner.proof_uri;
  for (const row of rows) {
    if (hasText(row.proof_uri)) return row.proof_uri;
  }
  return null;
}

function mergeCompletedAt(
  rows: QuestInstanceDedupeRow[],
  winner: QuestInstanceDedupeRow
): string | null {
  // Keep the canonical row's own completion time when present.
  if (hasText(winner.completed_at)) return winner.completed_at;

  let merged: string | null = null;
  for (const row of rows) {
    merged = earlierTimestamp(merged, row.completed_at);
  }
  return merged;
}

/** Build keep/delete/merge plans for every duplicate (template_id, date) group. */
export function planQuestInstanceDedupe(
  rows: QuestInstanceDedupeRow[]
): QuestInstanceCanonicalPlan[] {
  const groups = new Map<string, QuestInstanceDedupeRow[]>();

  for (const row of rows) {
    const key = `${row.template_id}::${row.date}`;
    const list = groups.get(key);
    if (list) {
      list.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  const plans: QuestInstanceCanonicalPlan[] = [];

  for (const group of groups.values()) {
    if (group.length < 2) continue;

    const winner = pickCanonicalQuestInstance(group);
    const proofUri = mergeProofUri(group, winner);
    const completedAt = mergeCompletedAt(group, winner);

    plans.push({
      templateId: winner.template_id,
      date: winner.date,
      keepId: winner.id,
      deleteIds: group.filter((row) => row.id !== winner.id).map((row) => row.id),
      merged: {
        status: winner.status,
        proofUri,
        completedAt,
      },
    });
  }

  return plans;
}

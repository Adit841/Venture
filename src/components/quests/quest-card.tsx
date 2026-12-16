import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ProofSubmissionPanel } from '@/components/quests/proof-submission-panel';
import { SAFETY_COPY } from '@/constants/safety';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { CompleteQuestInput } from '@/game/types';
import { useResponsive } from '@/hooks/use-responsive';
import type { DailyQuest, QuestCategory, QuestStatus } from '@/types/hunter';

const CATEGORY_COLORS: Record<QuestCategory, string> = {
  physical: SystemColors.str,
  intelligence: SystemColors.int,
  discipline: SystemColors.discipline,
};

const CATEGORY_LABELS: Record<QuestCategory, string> = {
  physical: 'PHYSICAL',
  intelligence: 'INTELLIGENCE',
  discipline: 'DISCIPLINE',
};

const STATUS_LABELS: Record<QuestStatus, string> = {
  pending: 'PENDING',
  completed: 'CLEARED',
  awaiting_approval: 'AWAITING APPROVAL',
  approved: 'APPROVED',
  missed: 'MISSED',
};

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

type QuestCardProps = {
  quest: DailyQuest;
  /** When true, hide/disable complete, timer, and proof actions (system freeze). */
  actionsDisabled?: boolean;
  onComplete: (
    questId: number,
    input?: CompleteQuestInput
  ) => void | Promise<unknown>;
};

export function QuestCard({ quest, onComplete, actionsDisabled = false }: QuestCardProps) {
  const { isPhone } = useResponsive();
  const isDone = quest.status === 'completed' || quest.status === 'approved';
  const isAwaiting = quest.status === 'awaiting_approval';
  const isPending = quest.status === 'pending' && !actionsDisabled;
  const needsProof = quest.proofType !== 'none';
  const needsTimer = quest.timerSeconds != null && quest.timerSeconds > 0;
  const [remaining, setRemaining] = useState(quest.timerSeconds ?? 0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerFinished, setTimerFinished] = useState(!needsTimer);
  const [submitting, setSubmitting] = useState(false);
  const [showProofPanel, setShowProofPanel] = useState(false);

  useEffect(() => {
    if (!timerRunning) {
      return;
    }

    const id = setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setTimerFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(id);
  }, [timerRunning]);

  const timerReady = !needsTimer || timerFinished;
  const canStartProof = isPending && timerReady && !submitting && needsProof;
  const canCompleteOrdinary = isPending && timerReady && !submitting && !needsProof;
  const proofPanelOpen = showProofPanel && isPending;
  const categoryColor = CATEGORY_COLORS[quest.category];

  let completeLabel = needsProof ? 'SUBMIT PROOF' : 'COMPLETE QUEST';
  if (isDone) {
    completeLabel = quest.status === 'approved' ? 'APPROVED' : 'QUEST CLEARED';
  } else if (isAwaiting) {
    completeLabel = 'AWAITING APPROVAL';
  } else if (actionsDisabled) {
    completeLabel = 'SYSTEM FROZEN';
  } else if (submitting) {
    completeLabel = 'SUBMITTING...';
  }

  return (
    <View
      style={[
        styles.card,
        isPhone && styles.cardPhone,
        isDone && styles.cardDone,
        isAwaiting && styles.cardAwaiting,
      ]}>
      <View style={styles.topRow}>
        <Text style={[styles.category, { color: categoryColor }]}>
          {CATEGORY_LABELS[quest.category]}
        </Text>
        <Text
          style={[
            styles.status,
            isDone && styles.statusDone,
            isAwaiting && styles.statusAwaiting,
          ]}>
          {STATUS_LABELS[quest.status]}
        </Text>
      </View>

      <Text style={[styles.title, isPhone && styles.titlePhone]}>{quest.title}</Text>
      <Text style={styles.description}>{quest.description}</Text>

      <View style={[styles.metaRow, isPhone && styles.metaRowPhone]}>
        <Text style={styles.meta}>
          TARGET {quest.targetValue} {quest.unit.toUpperCase()}
        </Text>
        <Text style={styles.reward}>
          +{quest.xp} XP · +{quest.gold} G
        </Text>
      </View>

      {needsProof && (
        <Text style={styles.proofBadge}>
          PROOF REQUIRED · {quest.proofType.toUpperCase()}
        </Text>
      )}

      {quest.rejectionReason && isPending && (
        <View style={styles.rejectBox}>
          <Text style={styles.rejectLabel}>REJECTED — TRY AGAIN</Text>
          <Text style={styles.rejectText}>{quest.rejectionReason}</Text>
        </View>
      )}

      {quest.category === 'physical' && (
        <View style={styles.tipBox}>
          <Text style={styles.tipLabel}>FORM TIP</Text>
          <Text style={styles.tipText}>{SAFETY_COPY.physicalFormTip}</Text>
        </View>
      )}

      {needsTimer && isPending && (
        <View style={styles.timerBox}>
          <Text style={styles.timerLabel}>TIMER</Text>
          <Text style={styles.timerValue}>{formatTimer(remaining)}</Text>
          {!timerFinished && !timerRunning && (
            <Pressable
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              onPress={() => setTimerRunning(true)}>
              <Text style={styles.secondaryBtnText}>START TIMER</Text>
            </Pressable>
          )}
          {timerRunning && <Text style={styles.timerHint}>Quest timer running...</Text>}
          {timerFinished && (
            <Text style={styles.timerHint}>
              {needsProof ? 'Timer complete. Submit your proof.' : 'Timer complete. Claim reward.'}
            </Text>
          )}
        </View>
      )}

      {isAwaiting && (
        <Text style={styles.awaitingHint}>
          Proof sent. A parent will review it soon. No rewards yet.
        </Text>
      )}

      {proofPanelOpen && needsProof && quest.proofType !== 'none' ? (
        <ProofSubmissionPanel
          questId={quest.id}
          proofType={quest.proofType}
          disabled={submitting}
          onCancel={() => setShowProofPanel(false)}
          onSubmit={async (proofSubmission) => {
            setSubmitting(true);
            try {
              return await onComplete(quest.id, {
                timerCompleted: timerReady,
                proofSubmission,
              });
            } finally {
              setSubmitting(false);
            }
          }}
        />
      ) : (
        <Pressable
          disabled={needsProof ? !canStartProof : !canCompleteOrdinary}
          onPress={() => {
            if (needsProof) {
              if (!canStartProof) return;
              setShowProofPanel(true);
              return;
            }
            if (!canCompleteOrdinary || !timerReady) {
              return;
            }
            setSubmitting(true);
            void Promise.resolve(
              onComplete(quest.id, {
                timerCompleted: timerReady,
              })
            ).finally(() => {
              setSubmitting(false);
            });
          }}
          style={({ pressed }) => [
            styles.completeBtn,
            (needsProof ? !canStartProof : !canCompleteOrdinary) && styles.completeBtnDisabled,
            pressed &&
              (needsProof ? canStartProof : canCompleteOrdinary) &&
              styles.pressed,
          ]}>
          <Text
            style={[
              styles.completeBtnText,
              (needsProof ? !canStartProof : !canCompleteOrdinary) &&
                styles.completeBtnTextDisabled,
            ]}>
            {completeLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: SystemColors.panel,
    borderColor: SystemColors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.four,
    gap: Spacing.two,
  },
  cardPhone: {
    padding: Spacing.three,
    borderRadius: 14,
  },
  cardDone: {
    opacity: 0.72,
    borderColor: SystemColors.success,
  },
  cardAwaiting: {
    borderColor: SystemColors.gold,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  category: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  status: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1,
  },
  statusDone: {
    color: SystemColors.success,
  },
  statusAwaiting: {
    color: SystemColors.gold,
  },
  title: {
    color: SystemColors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  titlePhone: {
    fontSize: 18,
  },
  description: {
    color: SystemColors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  metaRowPhone: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  meta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1,
  },
  reward: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  proofBadge: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  rejectBox: {
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.danger,
    borderRadius: 10,
    padding: Spacing.three,
    gap: 4,
  },
  rejectLabel: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  rejectText: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  tipBox: {
    marginTop: Spacing.one,
    backgroundColor: SystemColors.panelElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: SystemColors.border,
    padding: Spacing.three,
    gap: 4,
  },
  tipLabel: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 10,
    letterSpacing: 1.5,
  },
  tipText: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  timerBox: {
    marginTop: Spacing.one,
    alignItems: 'center',
    gap: Spacing.one,
    paddingVertical: Spacing.two,
    borderRadius: 12,
    backgroundColor: SystemColors.glowSoft,
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  timerLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    letterSpacing: 2,
  },
  timerValue: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 2,
  },
  timerHint: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  awaitingHint: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 11,
    lineHeight: 16,
  },
  secondaryBtn: {
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: SystemColors.glow,
  },
  secondaryBtnText: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  completeBtn: {
    marginTop: Spacing.two,
    backgroundColor: SystemColors.glow,
    borderRadius: 12,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  completeBtnDisabled: {
    backgroundColor: SystemColors.panelElevated,
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  completeBtnText: {
    color: SystemColors.background,
    fontFamily: Fonts.mono,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  completeBtnTextDisabled: {
    color: SystemColors.textMuted,
  },
  pressed: {
    opacity: 0.8,
  },
});

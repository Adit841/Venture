import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ProofSubmissionPanel } from '@/components/quests/proof-submission-panel';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { SpecialQuest, SpecialQuestAttempt } from '@/types/hunter';

type SpecialQuestCardProps = {
  quest: SpecialQuest;
  openAttempt?: SpecialQuestAttempt | null;
  /** When true, complete / proof actions stay off (system freeze). */
  actionsDisabled?: boolean;
  onStartAndComplete: (questId: number, proofSubmission?: string) => Promise<unknown>;
};

export function SpecialQuestCard({
  quest,
  openAttempt,
  onStartAndComplete,
  actionsDisabled = false,
}: SpecialQuestCardProps) {
  const [showProof, setShowProof] = useState(false);
  const needsProof = quest.proofType !== 'none';
  const rejected =
    openAttempt?.status === 'pending' && Boolean(openAttempt.rejectionReason);
  const canAct =
    !actionsDisabled &&
    quest.uiState === 'active' &&
    openAttempt?.status !== 'awaiting_approval';

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.badge}>SPECIAL</Text>
        <Text style={styles.state}>{quest.uiState.toUpperCase()}</Text>
      </View>
      <Text style={styles.title}>{quest.title}</Text>
      {quest.description ? <Text style={styles.description}>{quest.description}</Text> : null}
      <Text style={styles.meta}>
        {quest.endDate ? `Ends ${quest.endDate}` : 'No deadline'}
        {' · '}
        {quest.completionCount}/{quest.maxCompletions} clears
        {quest.requiresApproval || needsProof ? ' · Approval' : ''}
      </Text>
      <Text style={styles.reward}>
        +{quest.xp} XP · +{quest.gold} G
      </Text>

      {rejected ? (
        <Text style={styles.rejectNote}>
          Rejected — try again{openAttempt?.rejectionReason ? `: ${openAttempt.rejectionReason}` : ''}
        </Text>
      ) : null}

      {openAttempt?.status === 'awaiting_approval' ? (
        <Text style={styles.pendingNote}>Awaiting parent approval</Text>
      ) : null}

      {actionsDisabled && quest.uiState === 'active' ? (
        <Text style={styles.pendingNote}>System frozen — complete in Admin after date review</Text>
      ) : null}

      {canAct ? (
        showProof && needsProof && quest.proofType !== 'none' ? (
          <ProofSubmissionPanel
            questId={quest.id + 100000}
            proofType={quest.proofType}
            onCancel={() => setShowProof(false)}
            onSubmit={async (proofSubmission) => {
              setShowProof(false);
              await onStartAndComplete(quest.id, proofSubmission);
            }}
          />
        ) : (
          <Pressable
            style={({ pressed }) => [styles.completeBtn, pressed && styles.pressed]}
            onPress={() => {
              if (needsProof) {
                setShowProof(true);
                return;
              }
              void onStartAndComplete(quest.id);
            }}>
            <Text style={styles.completeBtnText}>
              {needsProof ? 'SUBMIT PROOF' : 'COMPLETE SPECIAL'}
            </Text>
          </Pressable>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    color: SystemColors.int,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  state: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  title: {
    color: SystemColors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  description: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  meta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  reward: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  pendingNote: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  rejectNote: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  completeBtn: {
    marginTop: 4,
    backgroundColor: SystemColors.glowSoft,
    borderWidth: 1,
    borderColor: SystemColors.glow,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  completeBtnText: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  pressed: {
    opacity: 0.8,
  },
});

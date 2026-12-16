import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SAFETY_COPY } from '@/constants/safety';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { BossObjectiveProgress, WeeklyBoss } from '@/types/hunter';

type BossCardProps = {
  boss: WeeklyBoss;
  /** When true, objective complete controls stay off (system freeze). */
  actionsDisabled?: boolean;
  onCompleteObjective?: (
    progressId: number,
    input?: { resultValue?: number; proofSubmission?: string }
  ) => Promise<unknown>;
};

function lifecycleColor(lifecycle: WeeklyBoss['lifecycle']): string {
  if (lifecycle === 'completed') return SystemColors.success;
  if (lifecycle === 'expired') return SystemColors.textMuted;
  if (lifecycle === 'upcoming') return SystemColors.gold;
  if (lifecycle === 'awaiting_approval') return SystemColors.gold;
  return SystemColors.danger;
}

function lifecycleLabel(lifecycle: WeeklyBoss['lifecycle']): string {
  if (lifecycle === 'awaiting_approval') return 'AWAITING APPROVAL';
  return lifecycle.toUpperCase();
}

function ObjectiveRow({
  objective,
  canAct,
  onComplete,
}: {
  objective: BossObjectiveProgress;
  canAct: boolean;
  onComplete?: BossCardProps['onCompleteObjective'];
}) {
  const [resultValue, setResultValue] = useState('');
  const cleared = objective.status === 'completed' || objective.status === 'approved';

  return (
    <View style={[styles.objective, cleared && styles.objectiveCleared]}>
      <View style={styles.objectiveTop}>
        <Text style={styles.objectiveTitle}>{objective.title}</Text>
        <Text style={[styles.objectiveStatus, cleared && styles.statusCleared]}>
          {objective.status.toUpperCase()}
        </Text>
      </View>
      {objective.description ? (
        <Text style={styles.objectiveDesc}>{objective.description}</Text>
      ) : null}
      <Text style={styles.objectiveMeta}>
        {objective.objectiveType === 'quest_template'
          ? `Daily quest progress ${Math.floor(objective.progressValue)}/${objective.targetCount}`
          : objective.objectiveType === 'benchmark'
            ? `Benchmark ${objective.benchmarkValue ?? 0} ${objective.benchmarkUnit}`.trim()
            : 'Custom objective'}
      </Text>

      {canAct && objective.status === 'pending' && objective.objectiveType !== 'quest_template' ? (
        <View style={styles.objectiveActions}>
          {objective.objectiveType === 'benchmark' ? (
            <TextInput
              value={resultValue}
              onChangeText={setResultValue}
              keyboardType="decimal-pad"
              placeholder="Result"
              placeholderTextColor={SystemColors.textMuted}
              style={styles.input}
            />
          ) : null}
          <Pressable
            style={({ pressed }) => [styles.completeBtn, pressed && styles.pressed]}
            onPress={() => {
              void onComplete?.(objective.id, {
                resultValue:
                  objective.objectiveType === 'benchmark' ? Number(resultValue) : undefined,
              });
            }}>
            <Text style={styles.completeBtnText}>
              {objective.objectiveType === 'benchmark' ? 'SUBMIT RESULT' : 'MARK DONE'}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export function BossCard({
  boss,
  onCompleteObjective,
  actionsDisabled = false,
}: BossCardProps) {
  const canAct =
    boss.lifecycle === 'active' && !boss.rewardsClaimed && !actionsDisabled;

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.badge}>WEEKLY BOSS</Text>
        <Text style={[styles.lifecycle, { color: lifecycleColor(boss.lifecycle) }]}>
          {lifecycleLabel(boss.lifecycle)}
        </Text>
      </View>
      <Text style={styles.title}>{boss.title}</Text>
      {boss.description ? <Text style={styles.description}>{boss.description}</Text> : null}
      <Text style={styles.meta}>
        {boss.startDate} → {boss.endDate}
        {boss.icon ? ` · ${boss.icon}` : ''}
      </Text>

      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${boss.progressPercent}%` }]} />
      </View>
      <Text style={styles.progressLabel}>
        {boss.objectivesCompleted}/{boss.objectivesTotal} objectives · {boss.progressPercent}%
      </Text>

      <Text style={styles.reward}>
        Rewards +{boss.xp} XP · +{boss.gold} G
        {boss.requiresApproval ? ' · Needs approval' : ''}
      </Text>
      <Text style={styles.safetyNote}>{SAFETY_COPY.physicalFormTip}</Text>

      {boss.status === 'awaiting_approval' ? (
        <Text style={styles.pendingNote}>Awaiting parent approval for boss rewards</Text>
      ) : null}
      {boss.rejectionReason ? (
        <Text style={styles.rejectNote}>Rejected: {boss.rejectionReason}</Text>
      ) : null}

      <View style={styles.objectives}>
        {boss.objectives.map((objective) => (
          <ObjectiveRow
            key={objective.id}
            objective={objective}
            canAct={canAct}
            onComplete={onCompleteObjective}
          />
        ))}
      </View>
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
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  lifecycle: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  title: {
    color: SystemColors.text,
    fontSize: 18,
    fontWeight: '700',
  },
  description: {
    color: SystemColors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  meta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: SystemColors.xpTrack,
    overflow: 'hidden',
    marginTop: 4,
  },
  progressFill: {
    height: '100%',
    backgroundColor: SystemColors.danger,
  },
  progressLabel: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  reward: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  safetyNote: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    lineHeight: 14,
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
  objectives: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  objective: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 10,
    padding: Spacing.two,
    gap: 4,
  },
  objectiveCleared: {
    borderColor: SystemColors.success,
  },
  objectiveTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  objectiveTitle: {
    color: SystemColors.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  objectiveStatus: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  statusCleared: {
    color: SystemColors.success,
  },
  objectiveDesc: {
    color: SystemColors.textSecondary,
    fontSize: 12,
  },
  objectiveMeta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
  objectiveActions: {
    gap: Spacing.one,
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 8,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 13,
  },
  completeBtn: {
    backgroundColor: SystemColors.glowSoft,
    borderWidth: 1,
    borderColor: SystemColors.glow,
    borderRadius: 8,
    paddingVertical: 8,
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

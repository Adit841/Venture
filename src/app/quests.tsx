import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { BossCard } from '@/components/quests/boss-card';
import { QuestCard } from '@/components/quests/quest-card';
import { SpecialQuestCard } from '@/components/quests/special-quest-card';
import { FreezeBanner } from '@/components/system/freeze-banner';
import { SAFETY_COPY } from '@/constants/safety';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useQuestBoard } from '@/hooks/use-quest-board';
import { useRolloverFreeze } from '@/hooks/use-rollover-freeze';

export default function QuestsScreen() {
  const {
    quests,
    boss,
    specials,
    workload,
    loading,
    error,
    completeQuest,
    completeObjective,
    completeSpecial,
    openAttemptFor,
    completedCount,
    totalCount,
  } = useQuestBoard();
  const { freeze, frozen } = useRolloverFreeze();

  return (
    <ScreenScaffold>
      <Text style={styles.heading}>[ DAILY QUEST ]</Text>
      <Text style={styles.subheading}>Today&apos;s objectives have arrived.</Text>

      {!loading && freeze?.freezeReason ? (
        <FreezeBanner
          freezeReason={freeze.freezeReason}
          message={freeze.message}
          deviceDate={freeze.deviceDate}
          daysAffected={freeze.daysAffected}
        />
      ) : null}

      {!loading && workload?.isRestDay ? (
        <View style={styles.restCard}>
          <Text style={styles.restLabel}>RECOVERY DAY</Text>
          <Text style={styles.restText}>{SAFETY_COPY.restDayHunter}</Text>
        </View>
      ) : null}

      {!loading && workload && !workload.isRestDay && workload.deferredPhysicalCount > 0 ? (
        <View style={styles.limitCard}>
          <Text style={styles.limitLabel}>WORKLOAD LIMIT</Text>
          <Text style={styles.limitText}>{SAFETY_COPY.workloadBlocked}</Text>
          <Text style={styles.limitMeta}>
            Physical today {workload.physicalAssigned}/{workload.caps.maxPhysicalQuestsPerDay} ·{' '}
            ~{workload.exerciseMinutesAssigned}/{workload.caps.maxExerciseMinutesPerDay} min
          </Text>
        </View>
      ) : null}

      <View style={styles.progressCard}>
        <Text style={styles.progressLabel}>PROGRESS</Text>
        <Text style={styles.progressValue}>
          {completedCount}/{totalCount}
        </Text>
        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${totalCount > 0 ? (completedCount / totalCount) * 100 : 0}%`,
              },
            ]}
          />
        </View>
      </View>

      {loading && (
        <View style={styles.centerBox}>
          <ActivityIndicator color={SystemColors.glow} />
          <Text style={styles.systemMsg}>[ Loading quest board... ]</Text>
        </View>
      )}

      {!loading && error && (
        <View style={styles.centerBox}>
          <Text style={styles.errorMsg}>[ ERROR ] {error}</Text>
        </View>
      )}

      {!loading && !error && boss ? (
        <>
          <Text style={styles.sectionHeading}>[ WEEKLY BOSS ]</Text>
          <Text style={styles.optionalNote}>{SAFETY_COPY.optionalChallengeNote}</Text>
          <BossCard
            boss={boss}
            actionsDisabled={frozen}
            onCompleteObjective={completeObjective}
          />
        </>
      ) : null}

      {!loading && !error && specials.length > 0 ? (
        <>
          <Text style={styles.sectionHeading}>[ SPECIAL QUESTS ]</Text>
          {specials.map((quest) => (
            <SpecialQuestCard
              key={quest.id}
              quest={quest}
              openAttempt={openAttemptFor(quest.id)}
              actionsDisabled={frozen}
              onStartAndComplete={completeSpecial}
            />
          ))}
        </>
      ) : null}

      {!loading && !error && quests.length === 0 && (
        <View style={styles.centerBox}>
          <Text style={styles.systemMsg}>
            {workload?.isRestDay
              ? '[ Recovery day — no daily quests ]'
              : '[ No daily quests scheduled ]'}
          </Text>
        </View>
      )}

      {!loading &&
        !error &&
        quests.map((quest) => (
          <QuestCard
            key={quest.id}
            quest={quest}
            actionsDisabled={frozen}
            onComplete={completeQuest}
          />
        ))}

      {!loading ? (
        <Text style={styles.disclaimer}>{SAFETY_COPY.disclaimer}</Text>
      ) : null}
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  sectionHeading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: Spacing.two,
  },
  optionalNote: {
    color: SystemColors.textMuted,
    fontSize: 12,
    lineHeight: 17,
  },
  subheading: {
    color: SystemColors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
  },
  restCard: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.gold,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  restLabel: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  restText: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  limitCard: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: 4,
  },
  limitLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  limitText: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  limitMeta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
  progressCard: {
    backgroundColor: SystemColors.panel,
    borderWidth: 1,
    borderColor: SystemColors.border,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  progressLabel: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  progressValue: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 22,
    fontWeight: '700',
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
    backgroundColor: SystemColors.success,
  },
  centerBox: {
    minHeight: 140,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  systemMsg: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
  errorMsg: {
    color: SystemColors.danger,
    fontFamily: Fonts.mono,
    fontSize: 12,
    textAlign: 'center',
  },
  disclaimer: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
    lineHeight: 14,
    marginTop: Spacing.two,
  },
});

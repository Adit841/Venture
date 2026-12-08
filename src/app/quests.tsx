import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { QuestCard } from '@/components/quests/quest-card';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useTodayQuests } from '@/hooks/use-today-quests';

export default function QuestsScreen() {
  const { quests, loading, error, completeQuest, completedCount, totalCount } = useTodayQuests();

  return (
    <ScreenScaffold>
      <Text style={styles.heading}>[ DAILY QUEST ]</Text>
      <Text style={styles.subheading}>Today&apos;s objectives have arrived.</Text>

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

      {!loading && !error && quests.length === 0 && (
        <View style={styles.centerBox}>
          <Text style={styles.systemMsg}>[ No daily quests scheduled ]</Text>
        </View>
      )}

      {!loading &&
        !error &&
        quests.map((quest) => (
          <QuestCard key={quest.id} quest={quest} onComplete={completeQuest} />
        ))}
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
  subheading: {
    color: SystemColors.textSecondary,
    fontSize: 15,
    lineHeight: 22,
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
});

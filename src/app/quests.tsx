import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { QuestCard } from '@/components/quests/quest-card';
import { BottomTabInset, Fonts, MaxContentWidth, Spacing, SystemColors } from '@/constants/theme';
import { useTodayQuests } from '@/hooks/use-today-quests';

export default function QuestsScreen() {
  const { quests, loading, error, completeQuest, completedCount, totalCount } = useTodayQuests();

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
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
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: SystemColors.background,
  },
  safe: {
    flex: 1,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.three,
  },
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  subheading: {
    color: SystemColors.textSecondary,
    fontSize: 16,
    marginBottom: Spacing.one,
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
    minHeight: 160,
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

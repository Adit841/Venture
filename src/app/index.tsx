import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ScreenScaffold } from '@/components/layout/screen-scaffold';
import { ScreenReveal } from '@/components/motion/screen-reveal';
import { RankProgressCard } from '@/components/status/rank-progress-card';
import { StatusWindow } from '@/components/status/status-window';
import { FreezeBanner } from '@/components/system/freeze-banner';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import { useRolloverFreeze } from '@/hooks/use-rollover-freeze';
import { useStatusSnapshot } from '@/hooks/use-status-snapshot';

export default function StatusScreen() {
  const { snapshot, loading, error, submitTrial } = useStatusSnapshot();
  const { freeze, frozen } = useRolloverFreeze();

  return (
    <ScreenScaffold>
      <ScreenReveal style={styles.reveal}>
        <Text style={styles.heading} data-reveal="">
          SYSTEM
        </Text>
        <Text style={styles.subheading} data-reveal="">
          Hunter Training Protocol
        </Text>

        {!loading && freeze?.freezeReason ? (
          <View data-reveal="">
            <FreezeBanner
              freezeReason={freeze.freezeReason}
              message={freeze.message}
              deviceDate={freeze.deviceDate}
              daysAffected={freeze.daysAffected}
            />
          </View>
        ) : null}

        {loading && (
          <View style={styles.centerBox} data-reveal="">
            <ActivityIndicator color={SystemColors.glow} />
            <Text style={styles.systemMsg}>[ Initializing Status Window... ]</Text>
          </View>
        )}

        {!loading && error && (
          <View style={styles.centerBox} data-reveal="">
            <Text style={styles.errorMsg}>[ ERROR ] {error}</Text>
          </View>
        )}

        {!loading && !error && snapshot && (
          <View data-reveal="" style={styles.stack}>
            <StatusWindow snapshot={snapshot} />
            <RankProgressCard
              rankProgress={snapshot.rankProgress}
              currentRank={snapshot.hunter.rank}
              level={snapshot.hunter.level}
              actionsDisabled={frozen}
              onSubmitTrial={submitTrial}
            />
          </View>
        )}
      </ScreenReveal>
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  reveal: {
    gap: Spacing.three,
  },
  stack: {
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
    fontSize: 15,
    lineHeight: 22,
  },
  centerBox: {
    minHeight: 200,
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
    lineHeight: 18,
    paddingHorizontal: Spacing.two,
    maxWidth: '100%',
  },
});

import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { RolloverFreezeReason } from '@/game/daily-rollover-engine';
import { rolloverFreezeBody, rolloverFreezeTitle } from '@/utils/rollover-ui';

type FreezeBannerProps = {
  freezeReason: RolloverFreezeReason;
  message?: string | null;
  deviceDate?: string;
  daysAffected?: number;
};

export function FreezeBanner({
  freezeReason,
  message,
  deviceDate,
  daysAffected,
}: FreezeBannerProps) {
  return (
    <View
      style={[
        styles.card,
        freezeReason === 'clock_rollback' ? styles.cardRollback : styles.cardHold,
      ]}
      accessibilityRole="summary">
      <Text style={styles.label}>{rolloverFreezeTitle(freezeReason)}</Text>
      <Text style={styles.body}>{rolloverFreezeBody(freezeReason, message)}</Text>
      {deviceDate ? (
        <Text style={styles.meta}>Device date: {deviceDate}</Text>
      ) : null}
      {freezeReason === 'gap_hold' && daysAffected != null && daysAffected > 0 ? (
        <Text style={styles.meta}>Days to review: {daysAffected}</Text>
      ) : null}
      <Text style={styles.cta}>Open Admin → Date to resolve.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  cardRollback: {
    backgroundColor: SystemColors.panel,
    borderColor: SystemColors.danger,
  },
  cardHold: {
    backgroundColor: SystemColors.panel,
    borderColor: SystemColors.gold,
  },
  label: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  body: {
    color: SystemColors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
  meta: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
  cta: {
    color: SystemColors.gold,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    marginTop: Spacing.one,
  },
});

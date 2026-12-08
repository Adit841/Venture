import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';

type XpBarProps = {
  xp: number;
  xpToNextLevel: number;
  level: number;
};

export function XpBar({ xp, xpToNextLevel, level }: XpBarProps) {
  const ratio = xpToNextLevel > 0 ? Math.max(0, Math.min(1, xp / xpToNextLevel)) : 0;

  return (
    <View style={styles.wrap}>
      <View style={styles.meta}>
        <Text style={styles.label}>XP</Text>
        <Text style={styles.values}>
          {xp} / {xpToNextLevel}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
      </View>
      <Text style={styles.hint}>Level {level} → {level + 1}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Spacing.one,
  },
  meta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 2,
  },
  values: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
  track: {
    height: 12,
    borderRadius: 6,
    backgroundColor: SystemColors.xpTrack,
    borderWidth: 1,
    borderColor: SystemColors.border,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: SystemColors.xpFill,
  },
  hint: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
});

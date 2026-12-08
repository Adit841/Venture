import { StyleSheet, Text, View } from 'react-native';

import { FillBar } from '@/components/motion/fill-bar';
import { Fonts, Spacing, SystemColors } from '@/constants/theme';

type XpBarProps = {
  xp: number;
  xpToNextLevel: number;
  level: number;
};

export function XpBar({ xp, xpToNextLevel, level }: XpBarProps) {
  const percent = xpToNextLevel > 0 ? Math.max(0, Math.min(100, (xp / xpToNextLevel) * 100)) : 0;

  return (
    <View style={styles.wrap} data-reveal="">
      <View style={styles.meta}>
        <Text style={styles.label}>XP</Text>
        <Text style={styles.values}>
          {xp} / {xpToNextLevel}
        </Text>
      </View>
      <FillBar
        percent={percent}
        color={SystemColors.xpFill}
        height={12}
        trackStyle={styles.track}
      />
      <Text style={styles.hint}>
        Level {level} → {level + 1}
      </Text>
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
    borderWidth: 1,
    borderColor: SystemColors.border,
  },
  hint: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 11,
  },
});

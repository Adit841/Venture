import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';

type StatBarProps = {
  label: string;
  value: number;
  color: string;
  max?: number;
};

export function StatBar({ label, value, color, max = 100 }: StatBarProps) {
  const ratio = Math.max(0, Math.min(1, value / max));

  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color }]}>{label}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${ratio * 100}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  label: {
    width: 92,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  track: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: SystemColors.xpTrack,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
  value: {
    width: 28,
    textAlign: 'right',
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 12,
    fontWeight: '600',
  },
});

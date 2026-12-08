import { StyleSheet, Text, View } from 'react-native';

import { Fonts, Spacing, SystemColors } from '@/constants/theme';
import type { StatPoint } from '@/types/hunter';

type SimpleBarChartProps = {
  data: StatPoint[];
  metric: keyof Omit<StatPoint, 'label'>;
  color: string;
};

export function SimpleBarChart({ data, metric, color }: SimpleBarChartProps) {
  const max = Math.max(...data.map((point) => point[metric]), 1);

  return (
    <View style={styles.wrap}>
      {data.map((point) => {
        const height = `${Math.max(8, (point[metric] / max) * 100)}%`;
        return (
          <View key={point.label} style={styles.col}>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { height, backgroundColor: color }]} />
            </View>
            <Text style={styles.value}>{point[metric]}</Text>
            <Text style={styles.label}>{point.label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Spacing.two,
    height: 140,
  },
  col: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    height: '100%',
  },
  barTrack: {
    flex: 1,
    width: '70%',
    justifyContent: 'flex-end',
    backgroundColor: SystemColors.xpTrack,
    borderRadius: 8,
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 8,
  },
  value: {
    color: SystemColors.text,
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
  },
  label: {
    color: SystemColors.textMuted,
    fontFamily: Fonts.mono,
    fontSize: 10,
  },
});

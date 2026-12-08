import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, Fonts, Spacing, SystemColors } from '@/constants/theme';

export default function QuestsScreen() {
  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <Text style={styles.heading}>[ DAILY QUEST ]</Text>
        <Text style={styles.body}>
          Quest completion, timers, and XP rewards land in Chunk 2.
        </Text>
        <Text style={styles.hint}>Status Window is live. Quests come next.</Text>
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
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.two,
  },
  heading: {
    color: SystemColors.glow,
    fontFamily: Fonts.mono,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  body: {
    color: SystemColors.text,
    fontSize: 16,
    lineHeight: 24,
  },
  hint: {
    color: SystemColors.textSecondary,
    fontFamily: Fonts.mono,
    fontSize: 12,
  },
});

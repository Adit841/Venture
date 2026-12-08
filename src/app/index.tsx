import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { StatusWindow } from '@/components/status/status-window';
import { BottomTabInset, Fonts, MaxContentWidth, Spacing, SystemColors } from '@/constants/theme';
import { useStatusSnapshot } from '@/hooks/use-status-snapshot';

export default function StatusScreen() {
  const { snapshot, loading, error } = useStatusSnapshot();

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
          <Text style={styles.heading}>SYSTEM</Text>
          <Text style={styles.subheading}>Hunter Training Protocol</Text>

          {loading && (
            <View style={styles.centerBox}>
              <ActivityIndicator color={SystemColors.glow} />
              <Text style={styles.systemMsg}>[ Initializing Status Window... ]</Text>
            </View>
          )}

          {!loading && error && (
            <View style={styles.centerBox}>
              <Text style={styles.errorMsg}>[ ERROR ] {error}</Text>
            </View>
          )}

          {!loading && !error && snapshot && <StatusWindow snapshot={snapshot} />}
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
    letterSpacing: 4,
  },
  subheading: {
    color: SystemColors.textSecondary,
    fontSize: 16,
    marginBottom: Spacing.one,
  },
  centerBox: {
    minHeight: 220,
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

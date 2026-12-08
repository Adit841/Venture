import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, SystemColors } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';

type ScreenScaffoldProps = {
  children: ReactNode;
  scroll?: boolean;
};

/** Consistent mobile-safe padding + max width for every screen. */
export function ScreenScaffold({ children, scroll = true }: ScreenScaffoldProps) {
  const { contentPaddingX, contentPaddingTop, sectionGap } = useResponsive();

  const contentStyle = {
    ...styles.content,
    paddingHorizontal: contentPaddingX,
    paddingTop: contentPaddingTop,
    paddingBottom: BottomTabInset + 16,
    gap: sectionGap,
  };

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={contentStyle}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, contentStyle]}>{children}</View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  safe: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
});

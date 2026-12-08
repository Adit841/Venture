import { DarkTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import AppTabs from '@/components/app-tabs';
import { SystemAtmosphere } from '@/components/effects/system-atmosphere';
import { SystemColors } from '@/constants/theme';

SplashScreen.preventAutoHideAsync();

const SystemTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: SystemColors.glow,
    background: SystemColors.background,
    card: SystemColors.panel,
    text: SystemColors.text,
    border: SystemColors.border,
    notification: SystemColors.gold,
  },
};

export default function RootLayout() {
  useEffect(() => {
    void SplashScreen.hideAsync();
  }, []);

  return (
    <ThemeProvider value={SystemTheme}>
      <StatusBar style="light" />
      <View style={styles.root}>
        <SystemAtmosphere />
        <View style={styles.foreground}>
          <AppTabs />
        </View>
      </View>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: SystemColors.background,
  },
  foreground: {
    flex: 1,
    zIndex: 1,
  },
});

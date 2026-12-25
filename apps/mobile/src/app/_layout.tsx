import { ApiProvider } from '@tallyboard/core/react';
import { onlineManager } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useSyncExternalStore } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui';
import { api } from '@/lib/api';
import { forgetStoredData, persistOptions, queryClient, watchDevice } from '@/lib/cache';
import { useColors } from '@/lib/theme';

function OfflineBanner() {
  const colors = useColors();
  const isOnline = useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  );
  if (isOnline) return null;
  return (
    <SafeAreaView
      edges={['bottom']}
      style={[styles.banner, { backgroundColor: colors.text }]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      <AppText kind="small" style={{ color: colors.background }}>
        No connection. You see the numbers from your last visit.
      </AppText>
    </SafeAreaView>
  );
}

export default function RootLayout() {
  const colors = useColors();
  useEffect(watchDevice, []);
  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
        <ApiProvider api={api} onPersonChange={forgetStoredData}>
          <StatusBar style="auto" />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.card },
              headerTintColor: colors.primary,
              headerTitleStyle: { color: colors.text },
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            {/* iOS shows this title on the back button of the next screen. */}
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Dashboards' }} />
            <Stack.Screen name="dashboards/[id]" options={{ title: '' }} />
          </Stack>
          <OfflineBanner />
        </ApiProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ banner: { paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' } });

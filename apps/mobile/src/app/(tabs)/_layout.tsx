import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '@/lib/theme';

const ICONS = {
  dashboards: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
  ask: 'M12 3l1.9 5.6L19.500 10.500 13.900 12.400 12 18l-1.900-5.600L4.500 10.500 10.100 8.600zM19 16v5M16.500 18.500h5',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500a7.500 7.500 0 0 1 15 0',
};

const icon =
  (name: keyof typeof ICONS) =>
  ({ color, size }: { color: ColorValue; size: number }) => (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={ICONS[name]} stroke={color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  );

const dashboardsIcon = icon('dashboards');
const askIcon = icon('ask');
const accountIcon = icon('account');

export default function TabsLayout() {
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerTitleStyle: { color: colors.text },
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Dashboards', tabBarIcon: dashboardsIcon }} />
      <Tabs.Screen name="ask" options={{ title: 'Ask', tabBarIcon: askIcon }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: accountIcon }} />
    </Tabs>
  );
}

import type { ExpoConfig } from 'expo/config';

/** Android refuses plain HTTP. It is only switched on for a build that talks to a server on the developer's machine. */
const isLocal = !process.env.EXPO_PUBLIC_API_URL?.startsWith('https://');

const config: ExpoConfig = {
  name: 'Tallyboard',
  slug: 'tallyboard',
  version: '1.0.0',
  scheme: 'tallyboard',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  ios: { bundleIdentifier: 'dev.tallyboard.app', supportsTablet: true },
  android: { package: 'dev.tallyboard.app' },
  plugins: ['expo-router', ['expo-build-properties', { android: { usesCleartextTraffic: isLocal } }]],
  experiments: { typedRoutes: false },
};

export default config;

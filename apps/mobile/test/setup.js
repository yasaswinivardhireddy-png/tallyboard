/* The parts of a phone that don't exist in Node. */
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: () => () => {} } }));
jest.mock('expo-haptics', () => ({
  AndroidHaptics: { Segment_Tick: 'segment-tick' },
  performAndroidHapticsAsync: async () => {},
  selectionAsync: async () => {},
}));

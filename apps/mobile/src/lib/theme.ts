import { Platform, StyleSheet, useColorScheme, type ViewStyle } from 'react-native';

/** The same colours as the web app, with the same contrast: 4.5:1 for text and 3:1 for lines and borders. */
const light = {
  background: '#f8f9fc',
  card: '#ffffff',
  text: '#171b26',
  muted: '#575e70',
  border: '#dfe2ea',
  control: '#858ca0',
  primary: '#2548c2',
  onPrimary: '#ffffff',
  selected: '#e6eafb',
  good: '#11693a',
  bad: '#b3231d',
  lines: ['#2548c2', '#b4560b', '#0b766e', '#a3219b', '#5b6b12'],
};

const dark: typeof light = {
  background: '#0d111a',
  card: '#171c27',
  text: '#f0f2f7',
  muted: '#a9b0c1',
  border: '#303746',
  control: '#747c90',
  primary: '#93aefc',
  onPrimary: '#0f1630',
  selected: '#27345e',
  good: '#6fd79b',
  bad: '#ff9d92',
  lines: ['#93aefc', '#f3ac5c', '#5fcfc4', '#ee93e4', '#bccf62'],
};

export type Colors = typeof light;
export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light);

/** Android draws depth with elevation. On iOS a card has a thin border and a soft shadow. */
export const cardShadow = Platform.select<ViewStyle>({
  android: { elevation: 1 },
  default: { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
});

export const layout = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

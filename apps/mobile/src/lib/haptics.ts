import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** A light tick, using what each system calls it. Phones without a motor, and people who turned it off, notice nothing. */
export function tick(): void {
  const done =
    Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Segment_Tick) : Haptics.selectionAsync();
  done.catch(() => {});
}

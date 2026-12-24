import { describeRange, RANGE_LABELS, RANGE_PRESETS } from '@tallyboard/core';
import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RangePickerProps } from '@/components/range-picker-props';
import { AppText, Button } from '@/components/ui';
import { useColors } from '@/lib/theme';

/** A bottom sheet, which is what people know from Android. The iOS version is in range-picker.ios.tsx. */
export function RangePicker({ value, onChange }: RangePickerProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Button label={`Dates: ${describeRange(value)}`} onPress={() => setIsOpen(true)} />
      {/* The back button of Android closes the sheet through onRequestClose. */}
      <Modal visible={isOpen} transparent animationType="slide" onRequestClose={() => setIsOpen(false)}>
        <Pressable accessibilityLabel="Close" style={styles.backdrop} onPress={() => setIsOpen(false)} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 12 }]}>
          <AppText kind="heading" style={styles.heading}>
            Dates
          </AppText>
          <FlatList
            data={RANGE_PRESETS}
            keyExtractor={(preset) => preset}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: item === value }}
                android_ripple={{ color: colors.selected }}
                style={[styles.option, item === value && { backgroundColor: colors.selected }]}
                onPress={() => {
                  onChange(item);
                  setIsOpen(false);
                }}
              >
                <AppText>{RANGE_LABELS[item]}</AppText>
              </Pressable>
            )}
          />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.45)' },
  sheet: { maxHeight: '75%', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 16 },
  heading: { paddingHorizontal: 20, paddingBottom: 8 },
  option: { minHeight: 52, paddingHorizontal: 20, justifyContent: 'center' },
});

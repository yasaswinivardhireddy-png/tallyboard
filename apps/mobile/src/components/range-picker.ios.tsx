import { describeRange, RANGE_LABELS, RANGE_PRESETS } from '@tallyboard/core';
import { ActionSheetIOS } from 'react-native';
import type { RangePickerProps } from '@/components/range-picker-props';
import { Button } from '@/components/ui';

/** On iOS a short list of choices belongs in an action sheet. Metro picks this file for iOS builds. */
export function RangePicker({ value, onChange }: RangePickerProps) {
  const open = () => {
    const labels = RANGE_PRESETS.map((preset) => RANGE_LABELS[preset]);
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Dates', options: [...labels, 'Cancel'], cancelButtonIndex: labels.length },
      (index) => {
        const preset = RANGE_PRESETS[index];
        if (preset) onChange(preset);
      },
    );
  };
  return <Button label={`Dates: ${describeRange(value)}`} onPress={open} />;
}

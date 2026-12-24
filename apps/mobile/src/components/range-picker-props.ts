import type { DateRange, RangePreset } from '@tallyboard/core';

export type RangePickerProps = { value: DateRange; onChange: (range: RangePreset) => void };

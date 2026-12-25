import {
  type Compare,
  type DateRange,
  fromDay,
  RANGE_LABELS,
  RANGE_PRESETS,
  type RangePreset,
  resolveRange,
  toDay,
} from '@tallyboard/core';
import { useInfo } from '@tallyboard/core/react';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

type DateFieldProps = { label: string; value: string; min: string; max: string; onChange: (date: string) => void };

/**
 * Only passes on complete dates. While someone types the year 2026, the browser reports the years 2, 20 and 202 first,
 * and none of those may change the page.
 */
function DateField({ label, value, min, max, onChange }: DateFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        min={min}
        max={max}
        value={draft ?? value}
        onChange={({ target }) => {
          const isComplete = target.value !== '' && target.validity.valid;
          setDraft(isComplete ? null : target.value);
          if (isComplete) onChange(target.value);
        }}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

type RangeProps = { value: DateRange; onChange: (range: DateRange) => void };

export function RangeSelect({ value, onChange }: RangeProps) {
  const id = useId();
  const { data: info } = useInfo();
  const isCustom = typeof value === 'object';

  const choose = (choice: string) => {
    if (choice !== 'custom') return onChange(choice as RangePreset);
    if (!info || isCustom) return;
    // Starts from the dates that are on screen, so nothing jumps until a date is changed.
    const [from, to] = resolveRange(value, toDay(info.firstDate), toDay(info.lastDate));
    onChange({ from: fromDay(from), to: fromDay(to) });
  };

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>Dates</Label>
        <NativeSelect id={id} value={isCustom ? 'custom' : value} onChange={(event) => choose(event.target.value)}>
          {RANGE_PRESETS.map((preset) => (
            <NativeSelectOption key={preset} value={preset}>
              {RANGE_LABELS[preset]}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value="custom">Choose dates…</NativeSelectOption>
        </NativeSelect>
      </div>
      {isCustom && info && (
        <>
          <DateField
            label="From"
            value={value.from}
            min={info.firstDate}
            max={value.to}
            onChange={(from) => onChange({ ...value, from })}
          />
          <DateField label="To" value={value.to} min={value.from} max={info.lastDate} onChange={(to) => onChange({ ...value, to })} />
        </>
      )}
    </div>
  );
}

type CompareProps = { value: Compare | undefined; onChange: (compare: Compare | undefined) => void };

export function CompareSelect({ value, onChange }: CompareProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>Compare with</Label>
      <NativeSelect
        id={id}
        value={value ?? 'none'}
        onChange={({ target }) => onChange(target.value === 'none' ? undefined : (target.value as Compare))}
      >
        <NativeSelectOption value="none">Nothing</NativeSelectOption>
        <NativeSelectOption value="previous_period">The period before</NativeSelectOption>
        <NativeSelectOption value="previous_year">The year before</NativeSelectOption>
      </NativeSelect>
    </div>
  );
}

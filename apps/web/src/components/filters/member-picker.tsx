import { type DimensionId, dimension } from '@tallyboard/core';
import { useId, useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

type Props = { id: DimensionId; selected: readonly string[]; onChange: (values: string[]) => void };

/** A list of check boxes with a search box when the list is long. */
export function MemberPicker({ id, selected, onChange }: Props) {
  const { values, plural } = dimension(id);
  const [search, setSearch] = useState('');
  const inputId = useId();
  const wanted = search.trim().toLowerCase();
  const shown = values.filter((value) => value.toLowerCase().includes(wanted));

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">Choose {plural}</legend>
      {values.length > 10 && (
        <Input
          type="search"
          aria-label={`Search ${plural}`}
          placeholder={`Search ${plural}`}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      )}
      <ul className="-mx-1 max-h-64 overflow-y-auto px-1">
        {shown.map((value) => (
          <li key={value}>
            <label
              htmlFor={`${inputId}-${value}`}
              className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-1.5 hover:bg-muted"
            >
              <Checkbox
                id={`${inputId}-${value}`}
                checked={selected.includes(value)}
                onCheckedChange={(isChecked) => onChange(isChecked ? [...selected, value] : selected.filter((v) => v !== value))}
              />
              {value}
            </label>
          </li>
        ))}
      </ul>
      <p role="status" className={shown.length === 0 ? 'text-muted-foreground' : 'sr-only'}>
        {shown.length === 0 ? `No ${plural} match "${search}".` : `${shown.length} ${plural}`}
      </p>
    </fieldset>
  );
}

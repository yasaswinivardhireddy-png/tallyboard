import { DIMENSION_IDS, type DimensionId, describeFilter, dimension, type Filter } from '@tallyboard/core';
import { ListFilterIcon, XIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { MemberPicker } from '@/components/filters/member-picker';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

type Props = { filters: readonly Filter[]; onChange: (filters: Filter[]) => void };

export function withFilter(filters: readonly Filter[], id: DimensionId, values: string[]): Filter[] {
  const others = filters.filter((f) => f.dimension !== id);
  return values.length > 0 ? [...others, { dimension: id, values }] : others;
}

export function FilterBar({ filters, onChange }: Props) {
  const [chosen, setChosen] = useState<DimensionId>('state');
  const id = useId();
  const valuesOf = (key: DimensionId) => filters.find((f) => f.dimension === key)?.values ?? [];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="border-input">
            <ListFilterIcon />
            Filter
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" aria-label="Filter the data">
          <div className="flex flex-col gap-1">
            <Label htmlFor={id}>Filter by</Label>
            <NativeSelect id={id} className="w-full" value={chosen} onChange={({ target }) => setChosen(target.value as DimensionId)}>
              {DIMENSION_IDS.map((key) => (
                <NativeSelectOption key={key} value={key}>
                  {dimension(key).label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <MemberPicker
            key={chosen}
            id={chosen}
            selected={valuesOf(chosen)}
            onChange={(values) => onChange(withFilter(filters, chosen, values))}
          />
        </PopoverContent>
      </Popover>
      {filters.length > 0 && (
        <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
          {filters.map((filter) => (
            <li key={filter.dimension}>
              <Button variant="secondary" onClick={() => onChange(filters.filter((f) => f !== filter))}>
                <span className="sr-only">Remove filter:</span>{' '}
                <span className="text-muted-foreground">{dimension(filter.dimension).label}</span> {describeFilter(filter)}
                <XIcon />
              </Button>
            </li>
          ))}
          {filters.length > 1 && (
            <li>
              <Button variant="ghost" onClick={() => onChange([])}>
                Clear all
              </Button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

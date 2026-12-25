import {
  DIMENSION_IDS,
  type DimensionId,
  dimension,
  type Grain,
  MEASURE_IDS,
  type MeasureId,
  measure,
  type QuerySpec,
} from '@tallyboard/core';
import { useId } from 'react';
import { CompareSelect, RangeSelect } from '@/components/filters/date-range';
import { FilterBar } from '@/components/filters/filter-bar';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

const NONE = 'none';
const MAX_MEASURES = 4;
const GRAIN_LABELS: Record<Grain, string> = { day: 'By day', week: 'By week', month: 'By month', quarter: 'By quarter' };
const RANKINGS = {
  all: 'All of them',
  'desc-5': 'Top 5',
  'desc-10': 'Top 10',
  'desc-20': 'Top 20',
  'asc-5': 'Lowest 5',
  'asc-10': 'Lowest 10',
};

type SelectProps = {
  label: string;
  value: string;
  options: readonly (readonly [value: string, label: string])[];
  onChange: (value: string) => void;
};

function Select({ label, value, options, onChange }: SelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect id={id} className="w-full" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([key, text]) => (
          <NativeSelectOption key={key} value={key}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Drops the parts of a query that no longer make sense after a change, such as a ranking without anything to rank. */
export function tidy(spec: QuerySpec): QuerySpec {
  const { sort, limit, ...rest } = spec;
  if (spec.dimensions.length === 0) return rest;
  const sortBy = sort && spec.measures.includes(sort.by) ? sort : sort && { ...sort, by: spec.measures[0] as MeasureId };
  return { ...rest, ...(sortBy && { sort: sortBy }), ...(limit && { limit }) };
}

export function QueryBuilder({ spec, onChange }: { spec: QuerySpec; onChange: (spec: QuerySpec) => void }) {
  const id = useId();
  const change = (patch: Partial<QuerySpec>) => onChange(tidy({ ...spec, ...patch }));
  const [first, second] = spec.dimensions;
  const splits = DIMENSION_IDS.map((key) => [key, dimension(key).label] as const);
  const ranking = spec.limit ? `${spec.sort?.direction ?? 'desc'}-${spec.limit}` : 'all';

  return (
    <form className="flex flex-col gap-5" onSubmit={(event) => event.preventDefault()} aria-label="Build a query">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Measures (up to {MAX_MEASURES})</legend>
        <div className="grid grid-cols-2 gap-x-3 lg:grid-cols-1">
          {MEASURE_IDS.map((key) => {
            const isOn = spec.measures.includes(key);
            const isLocked = isOn ? spec.measures.length === 1 : spec.measures.length === MAX_MEASURES;
            return (
              <label
                key={key}
                htmlFor={`${id}-${key}`}
                className="flex min-h-8 items-center gap-2.5 text-sm has-disabled:text-muted-foreground"
                title={measure(key).description}
              >
                <Checkbox
                  id={`${id}-${key}`}
                  checked={isOn}
                  disabled={isLocked}
                  onCheckedChange={(isChecked) =>
                    change({ measures: isChecked ? [...spec.measures, key] : spec.measures.filter((other) => other !== key) })
                  }
                />
                {measure(key).label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Select
          label="Split by"
          value={first ?? NONE}
          options={[[NONE, 'Nothing'], ...splits]}
          onChange={(value) =>
            change({ dimensions: value === NONE ? [] : [value as DimensionId, ...(second && second !== value ? [second] : [])] })
          }
        />
        <Select
          label="Then by"
          value={second ?? NONE}
          options={[[NONE, 'Nothing'], ...splits.filter(([key]) => key !== first)]}
          onChange={(value) => {
            if (value === NONE) return change({ dimensions: first ? [first] : [] });
            change({ dimensions: first ? [first, value as DimensionId] : [value as DimensionId] });
          }}
        />
        <Select
          label="Over time"
          value={spec.grain ?? NONE}
          options={[[NONE, 'No'], ...Object.entries(GRAIN_LABELS)]}
          onChange={(value) => change({ grain: value === NONE ? undefined : (value as Grain) })}
        />
        <Select
          label="Show"
          value={ranking}
          options={[
            ...Object.entries(RANKINGS),
            ...(ranking in RANKINGS ? [] : [[ranking, `${spec.sort?.direction === 'asc' ? 'Lowest' : 'Top'} ${spec.limit}`] as const]),
          ]}
          onChange={(value) => {
            const [direction, limit] = value.split('-') as ['asc' | 'desc' | 'all', string?];
            change({
              limit: limit ? Number(limit) : undefined,
              sort: direction === 'asc' ? { by: spec.measures[0] as MeasureId, direction } : undefined,
            });
          }}
        />
      </div>
      <RangeSelect value={spec.range} onChange={(range) => change({ range })} />
      <CompareSelect value={spec.compare} onChange={(compare) => change({ compare })} />
      <FilterBar filters={spec.filters} onChange={(filters) => change({ filters })} />
    </form>
  );
}

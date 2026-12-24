import { canonicalFilters } from '../src/canonical.ts';
import { resolveRange, toDay } from '../src/dates.ts';
import { dimension, type MeasureId } from '../src/model.ts';
import type { Filter, QuerySpec } from '../src/spec.ts';
import type { Case, Expected } from './ask-cases.ts';

export const TODAY = toDay('2026-11-30');
const FIRST = toDay('2024-12-01');

export const SLOTS = ['measures', 'dimensions', 'grain', 'range', 'filters', 'compare', 'order', 'limit'] as const;
export type Slot = (typeof SLOTS)[number];

function slotsOf(spec: QuerySpec): Record<Slot, string> {
  return {
    measures: spec.measures.toSorted().join(),
    dimensions: spec.dimensions.toSorted().join(),
    grain: spec.grain ?? '',
    // Two ways to write the same dates count as the same answer.
    range: resolveRange(spec.range, FIRST, TODAY).join(),
    filters: JSON.stringify(canonicalFilters(spec.filters)),
    compare: spec.compare ?? '',
    order: spec.sort?.direction === 'asc' ? 'asc' : '',
    limit: String(spec.limit ?? ''),
  };
}

function specOf(want: Expected): QuerySpec {
  const filters: Filter[] = [
    ...Object.entries(want.only ?? {}).map(([id, values]) => ({ dimension: id, values }) as Filter),
    ...Object.entries(want.except ?? {}).map(([id, values]) => {
      const key = id as Filter['dimension'];
      return { dimension: key, values: dimension(key).values.filter((v) => !values.includes(v)) };
    }),
  ];
  return {
    measures: want.measures,
    dimensions: want.by ?? [],
    ...(want.grain && { grain: want.grain }),
    range: want.range ?? 'last_90_days',
    filters,
    ...(want.compare && { compare: want.compare }),
    ...(want.lowestFirst && { sort: { by: want.measures[0] as MeasureId, direction: 'asc' as const } }),
    ...(want.limit && { limit: want.limit }),
  };
}

/** Names the parts of the answer that are wrong. An empty list is a fully correct answer. */
export function mistakes([, want]: Case, got: QuerySpec | null): (Slot | 'should refuse' | 'refused')[] {
  if (want === null) return got === null ? [] : ['should refuse'];
  if (got === null) return ['refused'];
  const expected = slotsOf(specOf(want));
  const actual = slotsOf(got);
  return SLOTS.filter((slot) => expected[slot] !== actual[slot]);
}

import {
  type Compare,
  canonicalFilters,
  compareSchema,
  type DateRange,
  DIMENSION_IDS,
  type DimensionId,
  dateRangeSchema,
  dimension,
  type Filter,
  type QuerySpec,
  querySpecSchema,
} from '@tallyboard/core';
import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

/**
 * What a person has chosen lives in the address bar. A copied link shows the same view, and "back" undoes a filter.
 * Addresses can be edited by hand, so everything that is read from one is checked first.
 */

export type Scope = { range: DateRange; compare: Compare | undefined; filters: Filter[] };

function readRange(text: string | null): DateRange | undefined {
  if (!text) return undefined;
  const [from, to] = text.split('..');
  const result = dateRangeSchema.safeParse(to === undefined ? text : { from, to });
  return result.success ? result.data : undefined;
}

export const writeRange = (range: DateRange): string => (typeof range === 'string' ? range : `${range.from}..${range.to}`);

export function readScope(params: URLSearchParams, defaults: Omit<Scope, 'filters'>): Scope {
  const compare = params.get('compare');
  const parsed = compareSchema.safeParse(compare);
  return {
    range: readRange(params.get('range')) ?? defaults.range,
    compare: compare === 'none' ? undefined : parsed.success ? parsed.data : defaults.compare,
    filters: canonicalFilters(
      DIMENSION_IDS.flatMap((id) => {
        const values = params.getAll(id).filter((value) => dimension(id).values.includes(value));
        return values.length > 0 ? [{ dimension: id, values }] : [];
      }),
    ),
  };
}

export function writeScope(params: URLSearchParams, scope: Partial<Scope>): URLSearchParams {
  const next = new URLSearchParams(params);
  if (scope.range) next.set('range', writeRange(scope.range));
  if ('compare' in scope) next.set('compare', scope.compare ?? 'none');
  if (scope.filters) {
    for (const id of DIMENSION_IDS) next.delete(id);
    for (const { dimension: id, values } of canonicalFilters(scope.filters)) for (const value of values) next.append(id, value);
  }
  return next;
}

export function useScope(defaults: Omit<Scope, 'filters'>): [Scope, (change: Partial<Scope>) => void] {
  const [params, setParams] = useSearchParams();
  const { range, compare } = defaults;
  const scope = useMemo(() => readScope(params, { range, compare }), [params, range, compare]);
  const change = useCallback(
    (next: Partial<Scope>) => setParams((current) => writeScope(current, next), { preventScrollReset: true }),
    [setParams],
  );
  return [scope, change];
}

/** Adds or removes one value. This is what a click on a bar does. */
export function toggleValue(filters: readonly Filter[], id: DimensionId, value: string): Filter[] {
  const current = filters.find((f) => f.dimension === id)?.values ?? [];
  const values = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return [...filters.filter((f) => f.dimension !== id), ...(values.length > 0 ? [{ dimension: id, values }] : [])];
}

const START: QuerySpec = { measures: ['sales'], dimensions: ['department'], range: 'last_90_days', filters: [] };

export function readSpec(params: URLSearchParams): QuerySpec {
  try {
    const result = querySpecSchema.safeParse(JSON.parse(params.get('q') ?? ''));
    return result.success ? result.data : START;
  } catch {
    return START;
  }
}

export const specLink = (spec: QuerySpec): string => `/explore?${new URLSearchParams({ q: JSON.stringify(spec) })}`;

export function useSpec(): [QuerySpec, (spec: QuerySpec) => void] {
  const [params, setParams] = useSearchParams();
  const spec = useMemo(() => readSpec(params), [params]);
  const change = useCallback((next: QuerySpec) => setParams({ q: JSON.stringify(next) }, { preventScrollReset: true }), [setParams]);
  return [spec, change];
}

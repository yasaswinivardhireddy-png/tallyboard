import { alignToWeekdays, type Day, type DayRange, fromDay, previousRange, resolveRange, startOf, weekdayOf } from '../dates.ts';
import { BASE_MEASURES, type BaseMeasure, type DimensionId, dimension, type Grain, type MeasureId, measure, STORES } from '../model.ts';
import type { QuerySpec } from '../spec.ts';
import type { Dataset } from './dataset.ts';

export type Values = (number | null)[];
export type QueryRow = { time?: string; keys: string[]; values: Values; previous?: Values };
export type QueryResult = {
  rows: QueryRow[];
  totals: { values: Values; previous?: Values };
  range: { from: string; to: string };
  /** Missing when no comparison was asked for, or when there is no data for the earlier dates. */
  previousRange?: { from: string; to: string };
  /** Number of groups before `limit` was applied. */
  groups: number;
  scanned: number;
  matched: number;
  elapsedMs: number;
};

type Column = 'day' | 'store' | 'department' | 'channel';
type Axis = { column: Column; codes: ArrayLike<number>; labels: string[]; stride: number };
type Sums = Record<BaseMeasure, Float64Array>;
type Aggregate = { size: number; count: Float64Array; sums: Sums; scanned: number; matched: number };

/** Added to the key of a filtered-out value. Four of these still fit in an int32 sum without wrapping to a positive number. */
const EXCLUDED = -(2 ** 29);

const COLUMN_OF: Record<DimensionId, Column> = {
  region: 'store',
  state: 'store',
  store: 'store',
  format: 'store',
  department: 'department',
  channel: 'channel',
  weekday: 'day',
};

/** The value of a dimension for every code in the column that stores it. */
export function dimensionCodes(ds: Dataset, id: DimensionId): number[] {
  const { values } = dimension(id);
  if (id === 'department' || id === 'channel' || id === 'store') return values.map((_, i) => i);
  if (id === 'weekday') return Array.from({ length: ds.rows / ds.rowsPerDay }, (_, d) => weekdayOf(ds.firstDay + d));
  return STORES.map((store) => values.indexOf(store[id]));
}

/** More than this can't be read in a chart or a table, and building it would keep everyone else waiting. */
export const MAX_GROUPS = 25_000;

export class QueryTooLargeError extends Error {
  constructor(groups: number) {
    super(`This could give ${groups.toLocaleString('en-US')} rows. Use fewer splits, fewer dates or longer periods.`);
  }
}

function timeAxis(ds: Dataset, grain: Grain, [from, to]: DayRange): Omit<Axis, 'stride'> {
  const labels: string[] = [];
  const codes = new Int32Array(ds.rows / ds.rowsPerDay);
  let current = Number.NaN;
  for (let day: Day = from; day <= to; day++) {
    const start = startOf(grain, day);
    if (start !== current) {
      current = start;
      labels.push(fromDay(Math.max(start, from)));
    }
    codes[day - ds.firstDay] = labels.length - 1;
  }
  return { column: 'day', codes, labels };
}

/**
 * Groups and filters in one step. Each stored column gets a small lookup table from its code to a partial group key,
 * or to a large negative number when a filter removes it. Adding four lookups gives the group of a row, and a
 * negative sum means that the row is out. Rows are in date order, so other dates are never read.
 */
function aggregate(ds: Dataset, axes: readonly Axis[], spec: QuerySpec, [from, to]: DayRange): Aggregate {
  const size = axes.reduce((product, axis) => product * axis.labels.length, 1);
  if (size > MAX_GROUPS) throw new QueryTooLargeError(size);
  const cardinality: Record<Column, number> = { day: ds.rows / ds.rowsPerDay, store: STORES.length, department: 10, channel: 3 };
  const lookup = Object.fromEntries(Object.entries(cardinality).map(([c, n]) => [c, new Int32Array(n)])) as Record<Column, Int32Array>;
  for (const axis of axes) {
    const table = lookup[axis.column];
    for (let code = 0; code < table.length; code++) table[code]! += axis.codes[code]! * axis.stride;
  }
  for (const filter of spec.filters) {
    const table = lookup[COLUMN_OF[filter.dimension]];
    const kept = new Set(filter.values.map((v) => dimension(filter.dimension).values.indexOf(v)));
    dimensionCodes(ds, filter.dimension).forEach((value, code) => {
      if (!kept.has(value)) table[code] = EXCLUDED;
    });
  }

  const start = Math.max(from - ds.firstDay, 0) * ds.rowsPerDay;
  const end = (Math.min(to, ds.lastDay) - ds.firstDay + 1) * ds.rowsPerDay;
  const scanned = Math.max(end - start, 0);
  const keys = new Int32Array(scanned);
  const count = new Float64Array(size);
  const { day, store, department, channel } = lookup;
  let matched = 0;
  for (let i = start, k = 0; i < end; i++, k++) {
    const key = day[ds.day[i]!]! + store[ds.store[i]!]! + department[ds.department[i]!]! + channel[ds.channel[i]!]!;
    keys[k] = key;
    if (key >= 0) {
      count[key]!++;
      matched++;
    }
  }
  const sums = {} as Sums;
  const needed = new Set(spec.measures.map(measure).flatMap(({ of }) => (typeof of === 'string' ? [of] : [of.numerator, of.denominator])));
  for (const name of BASE_MEASURES) {
    const column = ds[name];
    const sum = new Float64Array(size);
    sums[name] = sum;
    if (!needed.has(name)) continue;
    for (let i = start, k = 0; i < end; i++, k++) {
      const key = keys[k]!;
      if (key >= 0) sum[key]! += column[i]!;
    }
  }
  return { size, count, sums, scanned, matched };
}

const IN_CENTS: ReadonlySet<BaseMeasure> = new Set(['sales', 'margin', 'returns']);

function computeMeasure(id: MeasureId, sum: (base: BaseMeasure) => number): number | null {
  const { of, format } = measure(id);
  if (typeof of === 'string') return IN_CENTS.has(of) ? sum(of) / 100 : sum(of);
  const denominator = sum(of.denominator);
  if (denominator === 0) return null;
  return sum(of.numerator) / denominator / (format === 'currency' ? 100 : 1);
}

function valuesAt(result: Aggregate, group: number, measures: readonly MeasureId[]): Values {
  return measures.map((id) => computeMeasure(id, (base) => result.sums[base][group]!));
}

function totalsOf(result: Aggregate, measures: readonly MeasureId[]): Values {
  const totals = Object.fromEntries(BASE_MEASURES.map((b) => [b, result.sums[b].reduce((a, v) => a + v, 0)])) as Record<
    BaseMeasure,
    number
  >;
  return measures.map((id) => computeMeasure(id, (base) => totals[base]));
}

function withStrides(axes: readonly Omit<Axis, 'stride'>[]): Axis[] {
  let stride = 1;
  return axes
    .toReversed()
    .map((axis) => {
      const placed = { ...axis, stride };
      stride *= axis.labels.length;
      return placed;
    })
    .toReversed();
}

const byNumber = (a: number | null, b: number | null) => (a ?? Number.NEGATIVE_INFINITY) - (b ?? Number.NEGATIVE_INFINITY);

export function runQuery(ds: Dataset, spec: QuerySpec): QueryResult {
  const started = performance.now();
  const asked = resolveRange(spec.range, ds.firstDay, ds.lastDay);
  // Days without data can't add anything, so a range from the year 100 to 9999 costs no more than all dates.
  const range: DayRange = [Math.max(asked[0], ds.firstDay), Math.min(asked[1], ds.lastDay)];
  const isEmpty = range[0] > range[1];
  const categories = spec.dimensions.map((id) => ({
    column: COLUMN_OF[id],
    codes: dimensionCodes(ds, id),
    labels: [...dimension(id).values],
  }));
  const axesFor = (r: DayRange) => withStrides(spec.grain ? [timeAxis(ds, spec.grain, r), ...categories] : categories);
  const axes = axesFor(range);
  const current = aggregate(ds, axes, spec, range);

  const calendar = spec.compare && !isEmpty ? previousRange(spec.range, range, spec.compare) : undefined;
  // Compared with dates that are only partly in the data, sales would seem to have exploded.
  const before = calendar && calendar[0] >= ds.firstDay ? calendar : undefined;
  const aligned = before && (spec.grain === 'day' || spec.grain === 'week') ? alignToWeekdays(range, before) : before;
  const beforeAxes = aligned && aligned[0] >= ds.firstDay ? axesFor(aligned) : undefined;
  const previous = aligned && beforeAxes && aggregate(ds, beforeAxes, spec, aligned);
  // Totals always use the calendar, so a card and a chart of the same dates show the same change.
  const totalsBefore = before === aligned ? previous : before && aggregate(ds, [], spec, before);
  const none: Values = spec.measures.map(() => null);

  let rows: QueryRow[] = [];
  for (let group = 0; group < current.size; group++) {
    if (current.count[group] === 0) continue;
    const labels = axes.map((axis) => axis.labels[Math.floor(group / axis.stride) % axis.labels.length]!);
    const row: QueryRow = {
      ...(spec.grain && { time: labels[0]! }),
      keys: spec.grain ? labels.slice(1) : labels,
      values: valuesAt(current, group, spec.measures),
    };
    if (previous && beforeAxes) {
      // The nth point of this range lines up with the nth point of the range before it. Categories have the same key.
      const isInRange = !spec.grain || Math.floor(group / axes[0]!.stride) < beforeAxes[0]!.labels.length;
      row.previous = isInRange && previous.count[group]! > 0 ? valuesAt(previous, group, spec.measures) : none;
    }
    rows.push(row);
  }

  const groups = rows.length;
  if (!spec.grain) {
    const by = spec.sort ?? { by: spec.measures[0]!, direction: 'desc' as const };
    const index = spec.measures.indexOf(by.by);
    const sign = by.direction === 'asc' ? 1 : -1;
    // A split by weekday reads best from Monday to Sunday, so it keeps its natural order unless a sort is asked for.
    const natural = !spec.sort && !spec.limit && spec.dimensions.includes('weekday');
    if (index >= 0 && !natural) rows.sort((a, b) => sign * byNumber(a.values[index]!, b.values[index]!));
    if (spec.limit) rows = rows.slice(0, spec.limit);
  } else if (spec.limit && spec.dimensions.length > 0) {
    // "Top 5 departments by month" means five departments, each with all of its months.
    const { grain: _, compare: __, ...ranking } = spec;
    const top = new Set(runQuery(ds, ranking).rows.map((row) => row.keys.join('\u0000')));
    rows = rows.filter((row) => top.has(row.keys.join('\u0000')));
  }

  return {
    rows,
    totals: { values: totalsOf(current, spec.measures), ...(totalsBefore && { previous: totalsOf(totalsBefore, spec.measures) }) },
    range: isEmpty ? { from: fromDay(asked[0]), to: fromDay(asked[1]) } : { from: fromDay(range[0]), to: fromDay(range[1]) },
    ...(before && { previousRange: { from: fromDay(before[0]), to: fromDay(before[1]) } }),
    groups,
    scanned: current.scanned + (previous ? previous.scanned : 0),
    matched: current.matched + (previous ? previous.matched : 0),
    elapsedMs: Math.round((performance.now() - started) * 10) / 10,
  };
}

import { isWholePeriod } from './dates.ts';
import type { QueryResult, QueryRow } from './engine/query.ts';
import { formatPeriod } from './format.ts';
import { dimension, type MeasureId, measure, type ValueFormat } from './model.ts';
import type { Chart, QuerySpec } from './spec.ts';

/** Decisions about charts that are the same on every screen: which ones make sense, and how rows become series. */

export const MAX_SERIES = 5;

const isSum = (id: MeasureId) => typeof measure(id).of === 'string';

/** The charts that show a query truthfully, best first. Stacking rates would be wrong, so areas are only offered for sums. */
export function chartsFor(spec: QuerySpec): [Chart, ...Chart[]] {
  const splits = spec.dimensions.length;
  const area: Chart[] = isSum(spec.measures[0] as MeasureId) ? ['area'] : [];
  if (spec.grain) {
    if (splits === 0) return ['line', ...area, 'kpi', 'table'];
    // A heatmap by day would have hundreds of columns.
    if (splits === 1) return ['line', ...area, ...(spec.grain === 'day' ? [] : (['heatmap'] as const)), 'table'];
    return ['table'];
  }
  if (splits === 0) return ['kpi', 'table'];
  return splits === 1 ? ['bars', 'table'] : ['heatmap', 'table'];
}

export type Series = { key: string; name: string; format: ValueFormat; isPrevious: boolean };
export type Point = { time: string; label: string; values: Record<string, number | null> };
export type SeriesView = {
  series: Series[];
  points: Point[];
  format: ValueFormat;
  /** What the chart leaves out. The table always has everything. */
  notes: string[];
};

const total = (rows: readonly QueryRow[]) => rows.reduce((sum, row) => sum + (row.values[0] ?? 0), 0);

/** The rows of whole periods, when there are enough of them to draw a line. */
export function wholePeriods(spec: QuerySpec, result: QueryResult): QueryRow[] {
  const { grain } = spec;
  if (!grain) return result.rows;
  const whole = result.rows.filter((row) => isWholePeriod(row.time as string, grain, result.range));
  return new Set(whole.map((row) => row.time)).size >= 3 ? whole : result.rows;
}

/** Names a period, with its year when the dates are in more than one year. */
export const periodName = (time: string, spec: QuerySpec, { range }: QueryResult): string =>
  formatPeriod(time, spec.grain ?? 'day', range.from.slice(0, 4) !== range.to.slice(0, 4));

/** Turns rows into lines over time: one per value of the split, or one per measure when there is no split. */
export function toSeries(spec: QuerySpec, result: QueryResult): SeriesView {
  const first = spec.measures[0] as MeasureId;
  const { format } = measure(first);
  const rows = wholePeriods(spec, result);
  const times = [...new Set(rows.map((row) => row.time as string))];
  const points = new Map<string, Point>(times.map((time) => [time, { time, label: periodName(time, spec, result), values: {} }]));
  const series: Series[] = [];
  const notes: string[] = [];
  if (rows.length < result.rows.length) notes.push(`A ${spec.grain} that is only partly inside these dates is left out.`);

  if (spec.dimensions.length > 0) {
    const groups = new Map<string, QueryRow[]>();
    for (const row of rows) {
      const name = row.keys.join(', ');
      groups.set(name, [...(groups.get(name) ?? []), row]);
    }
    const largest = [...groups].sort(([, a], [, b]) => total(b) - total(a));
    for (const [i, [name, members]] of largest.slice(0, MAX_SERIES).entries()) {
      series.push({ key: `s${i}`, name, format, isPrevious: false });
      for (const row of members) (points.get(row.time as string) as Point).values[`s${i}`] = row.values[0] ?? null;
    }
    if (largest.length > MAX_SERIES) {
      notes.push(
        `These are the largest ${MAX_SERIES} of ${largest.length} ${dimension(spec.dimensions[0] as (typeof spec.dimensions)[number]).plural}. The table has all of them.`,
      );
    }
  } else {
    // Two units on one axis can't be compared, so only measures with the unit of the first one are drawn.
    const shown = spec.measures.filter((id) => measure(id).format === format);
    for (const id of shown) {
      const index = spec.measures.indexOf(id);
      series.push({ key: id, name: measure(id).label, format, isPrevious: false });
      for (const row of rows) (points.get(row.time as string) as Point).values[id] = row.values[index] ?? null;
    }
    if (shown.length < spec.measures.length)
      notes.push(`Only measures in the same unit as ${measure(first).label.toLowerCase()} are drawn. The table has all of them.`);
    if (shown.length === 1 && rows.some((row) => row.previous)) {
      series.push({ key: 'before', name: spec.compare === 'previous_year' ? 'Year before' : 'Period before', format, isPrevious: true });
      for (const row of rows) (points.get(row.time as string) as Point).values.before = row.previous?.[0] ?? null;
      if (spec.grain === 'day' || spec.grain === 'week')
        notes.push('The dashed line is moved by whole weeks, so Mondays are compared with Mondays.');
    }
  }
  return {
    series,
    points: [...points.values()],
    format,
    notes,
  };
}

export type Grid = {
  columns: { key: string; label: string }[];
  rows: { name: string; cells: { value: number | null; strength: number }[] }[];
  format: ValueFormat;
};

/** Turns rows into a grid. `strength` goes from 0 to 1 within each row, so a small department shows its pattern as clearly as a large one. */
export function toGrid(spec: QuerySpec, result: QueryResult): Grid {
  const { format } = measure(spec.measures[0] as MeasureId);
  const rowId = spec.dimensions[0] as (typeof spec.dimensions)[number];
  const columnId = spec.dimensions[1];
  const cells = new Map<string, Map<string, number | null>>();
  // Keyed by the date and not by its label: 3 August is in both years.
  const present = new Map<string, string>();
  for (const row of result.rows) {
    const [name, other] = row.keys as [string, string?];
    const column = columnId ? (other as string) : (row.time as string);
    if (!present.has(column)) present.set(column, columnId ? column : periodName(column, spec, result));
    const line = cells.get(name) ?? new Map<string, number | null>();
    line.set(column, row.values[0] ?? null);
    cells.set(name, line);
  }
  const order = columnId ? dimension(columnId).values.filter((v) => present.has(v)) : [...present.keys()];
  const columns = order.map((key) => ({ key, label: present.get(key) as string }));
  const names = dimension(rowId).values.filter((v) => cells.has(v));
  return {
    columns,
    format,
    rows: names.map((name) => {
      const values = columns.map(({ key }) => cells.get(name)?.get(key) ?? null);
      const known = values.filter((v) => v !== null);
      const low = Math.min(...known);
      const high = Math.max(...known);
      return {
        name,
        cells: values.map((value) => ({ value, strength: value === null || high === low ? 0 : (value - low) / (high - low) })),
      };
    }),
  };
}

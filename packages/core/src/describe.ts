import { periodName, wholePeriods } from './charts.ts';
import { RANGE_LABELS } from './dates.ts';
import type { QueryResult } from './engine/query.ts';
import { changeOf, formatDate, formatValue } from './format.ts';
import { dimension, type Grain, measure } from './model.ts';
import type { Filter, QuerySpec } from './spec.ts';

const EVERY: Record<Grain, string> = { day: 'daily', week: 'weekly', month: 'monthly', quarter: 'quarterly' };

export function joinWords(words: readonly string[], conjunction = 'and'): string {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')} ${conjunction} ${words.at(-1)}`;
}

export function describeRange(range: QuerySpec['range']): string {
  if (typeof range === 'string') return RANGE_LABELS[range];
  return range.from === range.to ? formatDate(range.from) : `${formatDate(range.from)} to ${formatDate(range.to)}`;
}

export function describeFilter(filter: Filter): string {
  const { values, plural } = dimension(filter.dimension);
  const excluded = values.filter((v) => !filter.values.includes(v));
  if (filter.values.length > 3 && excluded.length <= 3) return `All ${plural} except ${joinWords(excluded)}`;
  return filter.values.length > 3 ? `${filter.values.length} ${plural}` : joinWords(filter.values);
}

/** A sentence-case title such as "Net sales by department". */
export function describeSpec(spec: QuerySpec): string {
  const measures = joinWords(spec.measures.map((id, i) => (i === 0 ? measure(id).label : measure(id).label.toLowerCase())));
  const by = spec.dimensions.map((id) => dimension(id).label.toLowerCase());
  const split = by.length > 0 ? ` by ${joinWords(by)}` : '';
  const top = spec.limit && by.length > 0 ? `, ${spec.sort?.direction === 'asc' ? 'lowest' : 'top'} ${spec.limit}` : '';
  return `${measures}${split}${spec.grain ? `, ${EVERY[spec.grain]}` : ''}${top}`;
}

/**
 * Says in words what a chart shows. It is the text alternative of every chart on web and mobile, so a person who
 * can't see the chart learns the same main points: the total, the change, the highest and the lowest value.
 */
export function describeResult(spec: QuerySpec, result: QueryResult): string {
  const id = spec.measures[0];
  if (!id || result.rows.length === 0) return 'No sales match these filters.';
  const { label, format } = measure(id);
  const show = (value: number | null | undefined) => formatValue(value, format, true);
  const sentences: string[] = [];

  const total = result.totals.values[0];
  const change = changeOf(total, result.totals.previous?.[0], measure(id));
  const against = spec.compare === 'previous_year' ? 'the year before' : 'the period before';
  sentences.push(`${label}: ${show(total)}${change ? `, ${change.text.toLowerCase()} on ${against}` : ''}.`);
  if (spec.compare && !result.previousRange) sentences.push(`There is no data for ${against}.`);

  if (result.rows.length > 1) {
    const name = (row: QueryResult['rows'][number]) =>
      [row.time && periodName(row.time, spec, result), ...row.keys].filter(Boolean).join(', ');
    const known = wholePeriods(spec, result).filter((row) => row.values[0] !== null);
    const highest = known.reduce((a, b) => ((b.values[0] as number) > (a.values[0] as number) ? b : a), known[0] as (typeof known)[number]);
    const lowest = known.reduce((a, b) => ((b.values[0] as number) < (a.values[0] as number) ? b : a), known[0] as (typeof known)[number]);
    // The last of a top five is not the lowest of all.
    const among = spec.limit ? ' of these' : '';
    if (highest && lowest) {
      sentences.push(
        `Highest${among}: ${name(highest)}, ${show(highest.values[0])}. Lowest${among}: ${name(lowest)}, ${show(lowest.values[0])}.`,
      );
    }
  }
  return sentences.join(' ');
}

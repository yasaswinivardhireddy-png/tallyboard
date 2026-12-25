import type { Grain } from './model.ts';

/** Whole days since 1970-01-01. Working in days means that time zones and daylight saving can't move a date. */
export type Day = number;
export type DayRange = readonly [from: Day, to: Day];

const MS_PER_DAY = 86_400_000;

export function toDay(iso: string): Day {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / MS_PER_DAY;
}

export function fromDay(day: Day): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = toDay(text);
  return Number.isFinite(day) && fromDay(day) === text;
}

/** Monday is 0. The epoch was a Thursday. */
export function weekdayOf(day: Day): number {
  return (((day + 3) % 7) + 7) % 7;
}

/** Moves by calendar months and clamps to the end of the month, so 31 March minus one month is 28 February. */
export function addMonths(day: Day, months: number): Day {
  const date = new Date(day * MS_PER_DAY);
  const target = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
  const lastDayOfMonth = Date.UTC(Math.floor(target / 12), (target % 12) + 1, 0) / MS_PER_DAY;
  return Math.min(lastDayOfMonth, lastDayOfMonth - new Date(lastDayOfMonth * MS_PER_DAY).getUTCDate() + date.getUTCDate());
}

export function startOf(grain: Grain, day: Day): Day {
  if (grain === 'day') return day;
  if (grain === 'week') return day - weekdayOf(day);
  const date = new Date(day * MS_PER_DAY);
  const month = date.getUTCMonth();
  return Date.UTC(date.getUTCFullYear(), grain === 'month' ? month : month - (month % 3), 1) / MS_PER_DAY;
}

/**
 * Moves an earlier range by whole weeks, so that a Monday is compared with a Monday. Shoppers come at the weekend, and
 * two lines that are a day apart would show a rise and a fall every week.
 */
export function alignToWeekdays([from, to]: DayRange, before: DayRange): DayRange {
  const days = from - before[0];
  // A year is 52 weeks. Shorter distances are rounded up, so that the two ranges never overlap.
  const shift = 7 * (days >= 360 ? Math.round(days / 7) : Math.ceil(days / 7));
  return [from - shift, to - shift];
}

/**
 * Whether a period lies completely inside a range. The last week of a range often has one day of sales in it, which
 * looks like a collapse in a chart although nothing happened.
 */
export function isWholePeriod(start: string, grain: Grain, range: { from: string; to: string }): boolean {
  const first = toDay(start);
  if (startOf(grain, first) !== first) return false;
  const next = grain === 'day' ? first + 1 : grain === 'week' ? first + 7 : addMonths(first, grain === 'month' ? 1 : 3);
  return next - 1 <= toDay(range.to);
}

export const RANGE_LABELS = {
  last_7_days: 'Last 7 days',
  last_28_days: 'Last 28 days',
  last_90_days: 'Last 90 days',
  this_month: 'This month',
  last_month: 'Last month',
  this_quarter: 'This quarter',
  last_quarter: 'Last quarter',
  this_year: 'This year',
  last_year: 'Last year',
  last_12_months: 'Last 12 months',
  all: 'All dates',
} as const;

export type RangePreset = keyof typeof RANGE_LABELS;
export const RANGE_PRESETS = Object.keys(RANGE_LABELS) as [RangePreset, ...RangePreset[]];

export type DateRange = RangePreset | { from: string; to: string };
export type Compare = 'previous_period' | 'previous_year';

/** `today` is the last day that has data, so a preset never ends in empty days. */
export function resolveRange(range: DateRange, firstDay: Day, today: Day): DayRange {
  if (typeof range === 'object') return [toDay(range.from), toDay(range.to)];
  const month = startOf('month', today);
  const quarter = startOf('quarter', today);
  const year = addMonths(month, -new Date(today * MS_PER_DAY).getUTCMonth());
  switch (range) {
    case 'last_7_days':
      return [today - 6, today];
    case 'last_28_days':
      return [today - 27, today];
    case 'last_90_days':
      return [today - 89, today];
    case 'this_month':
      return [month, today];
    case 'last_month':
      return [addMonths(month, -1), month - 1];
    case 'this_quarter':
      return [quarter, today];
    case 'last_quarter':
      return [addMonths(quarter, -3), quarter - 1];
    case 'this_year':
      return [year, today];
    case 'last_year':
      return [addMonths(year, -12), year - 1];
    case 'last_12_months':
      return [addMonths(today + 1, -12), today];
    case 'all':
      return [firstDay, today];
  }
}

const CALENDAR_MONTHS: Partial<Record<RangePreset, number>> = {
  this_month: 1,
  last_month: 1,
  this_quarter: 3,
  last_quarter: 3,
  this_year: 12,
  last_year: 12,
  last_12_months: 12,
};

/** Calendar ranges are compared with the calendar unit before them; any other range with the same number of days before it. */
export function previousRange(range: DateRange, [from, to]: DayRange, compare: Compare): DayRange {
  // A few days are compared with the same weekdays 52 weeks earlier, so Black Friday meets the Black Friday before it.
  if (compare === 'previous_year' && to - from < 6) return [from - 364, to - 364];
  const months = compare === 'previous_year' ? 12 : typeof range === 'string' ? CALENDAR_MONTHS[range] : undefined;
  if (months === undefined) return [from - (to - from + 1), from - 1];
  const start = addMonths(from, -months);
  // A whole month, quarter or year is compared with a whole one, even when the two have different lengths.
  const endsWithMonth = startOf('month', to + 1) === to + 1;
  return [start, endsWithMonth ? addMonths(to + 1, -months) - 1 : addMonths(to, -months)];
}

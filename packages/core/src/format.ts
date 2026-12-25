import type { Grain, ValueFormat } from './model.ts';

const UNITS = [
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
] as const;

function grouped(value: number, digits: number): string {
  const [whole, fraction] = value.toFixed(digits).split('.') as [string, string?];
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (fraction ? `.${fraction}` : '');
}

/**
 * Formats a value the same way on every platform. Compact notation in `Intl.NumberFormat` differs between
 * browsers and React Native's Hermes engine, so it is not used here.
 */
export function formatValue(value: number | null | undefined, format: ValueFormat, compact = false): string {
  if (value === null || value === undefined) return 'No data';
  if (format === 'percent') return `${(value * 100).toFixed(1)}%`;
  const sign = value < 0 ? '-' : '';
  const size = Math.abs(value);
  const symbol = format === 'currency' ? '$' : '';
  if (compact) {
    // The threshold is a little under the unit, so 999,950 becomes 1M and not 1000K.
    const unit = UNITS.find(([limit]) => size >= limit * 0.99995);
    if (unit) return `${sign}${symbol}${(size / unit[0]).toFixed(1).replace('.0', '')}${unit[1]}`;
  }
  return `${sign}${symbol}${grouped(size, format === 'currency' && size < 1000 && !(compact && Number.isInteger(size)) ? 2 : 0)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatDate(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

export function formatPeriod(iso: string, grain: Grain, withYear = false): string {
  const month = Number(iso.slice(5, 7));
  if (grain === 'month') return `${MONTHS[month - 1]} ${iso.slice(0, 4)}`;
  if (grain === 'quarter') return `Q${Math.ceil(month / 3)} ${iso.slice(0, 4)}`;
  return `${Number(iso.slice(8, 10))} ${MONTHS[month - 1]}${withYear ? ` ${iso.slice(0, 4)}` : ''}`;
}

export type Change = { ratio: number; text: string; tone: 'good' | 'bad' | 'neutral' };

/**
 * The change between two values. The tone follows the meaning: a rise in returns is bad news. A rate changes by
 * points, because "up 3%" could mean from 20% to 23% or from 20% to 20.6%.
 */
export function changeOf(
  value: number | null | undefined,
  previous: number | null | undefined,
  { goodWhen, format }: { goodWhen: 'up' | 'down'; format: ValueFormat },
): Change | null {
  if (value === null || value === undefined || !previous) return null;
  const ratio = value / previous - 1;
  const rounded = Math.round((format === 'percent' ? value - previous : ratio) * 1000) / 10;
  if (rounded === 0) return { ratio, text: 'No change', tone: 'neutral' };
  const rose = rounded > 0;
  return {
    ratio,
    text: `${rose ? 'Up' : 'Down'} ${Math.abs(rounded).toFixed(1)}${format === 'percent' ? ' points' : '%'}`,
    tone: rose === (goodWhen === 'up') ? 'good' : 'bad',
  };
}

import { type Day, fromDay, startOf, toDay, weekdayOf } from '../dates.ts';
import { DIMENSIONS, STORES } from '../model.ts';

/**
 * Two years of daily sales for 60 stores, 10 departments and 3 channels: 1,314,000 rows.
 * The data is synthetic and deterministic. It uses only + - * / so every JavaScript engine produces the same rows.
 *
 * Rows are stored as columns of small integers, in date order. Money is in whole cents, so sums are exact.
 */
export type Dataset = {
  firstDay: Day;
  lastDay: Day;
  rows: number;
  rowsPerDay: number;
  day: Uint16Array;
  store: Uint8Array;
  department: Uint8Array;
  channel: Uint8Array;
  sales: Int32Array;
  units: Int32Array;
  orders: Int32Array;
  margin: Int32Array;
  returns: Int32Array;
};

export const FIRST_DATE = '2024-12-01';
export const LAST_DATE = '2026-11-30';

type Department = {
  sales: number;
  price: number;
  margin: number;
  returns: number;
  perOrder: number;
  online: number;
  months: readonly number[];
};

/** Average daily sales of a mid-size store in dollars, unit price, margin rate, return rate, items per order, share sold online. */
const DEPARTMENTS: readonly Department[] = [
  {
    sales: 9200,
    price: 3.6,
    margin: 0.24,
    returns: 0.004,
    perOrder: 9,
    online: 0.9,
    months: [98, 96, 98, 99, 100, 101, 102, 100, 98, 100, 108, 112],
  },
  {
    sales: 4100,
    price: 2.9,
    margin: 0.31,
    returns: 0.006,
    perOrder: 5,
    online: 0.7,
    months: [90, 92, 96, 102, 110, 116, 118, 112, 102, 96, 98, 100],
  },
  {
    sales: 2600,
    price: 7.4,
    margin: 0.27,
    returns: 0.011,
    perOrder: 2.4,
    online: 1.2,
    months: [104, 98, 101, 102, 100, 98, 98, 102, 103, 100, 98, 98],
  },
  {
    sales: 2200,
    price: 8.9,
    margin: 0.36,
    returns: 0.018,
    perOrder: 2,
    online: 1.3,
    months: [103, 102, 98, 98, 101, 102, 101, 98, 96, 96, 102, 116],
  },
  {
    sales: 2900,
    price: 21,
    margin: 0.22,
    returns: 0.003,
    perOrder: 1.3,
    online: 0.8,
    months: [112, 110, 104, 100, 96, 92, 90, 94, 100, 106, 108, 106],
  },
  {
    sales: 3100,
    price: 86,
    margin: 0.16,
    returns: 0.062,
    perOrder: 1.1,
    online: 1.9,
    months: [84, 82, 84, 86, 88, 92, 96, 98, 90, 92, 172, 168],
  },
  {
    sales: 1900,
    price: 17,
    margin: 0.42,
    returns: 0.094,
    perOrder: 1.8,
    online: 1.6,
    months: [82, 84, 98, 104, 104, 98, 96, 118, 104, 98, 116, 134],
  },
  {
    sales: 1100,
    price: 19,
    margin: 0.33,
    returns: 0.041,
    perOrder: 1.6,
    online: 1.7,
    months: [62, 66, 74, 78, 80, 84, 84, 80, 78, 96, 214, 262],
  },
  {
    sales: 1800,
    price: 24,
    margin: 0.34,
    returns: 0.048,
    perOrder: 1.7,
    online: 1.1,
    months: [70, 76, 108, 140, 148, 128, 110, 98, 92, 86, 84, 90],
  },
  {
    sales: 1000,
    price: 29,
    margin: 0.31,
    returns: 0.052,
    perOrder: 1.4,
    online: 1.2,
    months: [92, 90, 98, 108, 116, 120, 112, 106, 94, 86, 98, 112],
  },
];

/** Monday to Sunday. Shoppers visit at the weekend and order deliveries in the week. */
const WEEKDAYS = [
  [0.86, 0.84, 0.87, 0.93, 1.08, 1.26, 1.16],
  [1.0, 0.97, 0.98, 1.0, 1.06, 1.03, 0.96],
  [1.08, 1.05, 1.04, 1.02, 0.98, 0.91, 0.92],
] as const;

const CHANNEL_SHARE = [0.76, 0.14, 0.1] as const;
const CHANNEL_GROWTH_PER_YEAR = [0.015, 0.16, 0.27] as const;
const FORMAT_SCALE: Record<string, number> = { Superstore: 1.7, Market: 0.95, Express: 0.42 };

/** Deterministic noise in [0, 1). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Moves smoothly from the middle of one month to the middle of the next. */
function seasonal(months: readonly number[], day: Day): number {
  const month = startOf('month', day);
  const index = Number(fromDay(day).slice(5, 7)) - 1;
  const position = (day - month - 14) / 30;
  const from = months[index] as number;
  const to = months[(index + (position < 0 ? 11 : 1)) % 12] as number;
  return (from + (to - from) * Math.min(Math.abs(position), 0.5)) / 100;
}

/** Three stories for people to find: a storm, a promotion and a cooling failure. */
function event(date: string, state: string, department: number, channel: number): { sales: number; returns: number; margin: number } {
  if (state === 'Texas' && date >= '2026-08-17' && date <= '2026-08-20')
    return { sales: channel === 0 ? 0.24 : 0.45, returns: 1, margin: 1 };
  if (department === 5 && date >= '2025-11-28' && date <= '2025-12-01') return { sales: 2.6, returns: 1.1, margin: 0.72 };
  if (department === 5 && date >= '2026-11-27' && date <= '2026-11-30') return { sales: 2.9, returns: 1.1, margin: 0.7 };
  if (state === 'California' && department === 1 && date >= '2026-10-05' && date <= '2026-10-25')
    return { sales: 0.9, returns: 9, margin: 0.62 };
  return { sales: 1, returns: 1, margin: 1 };
}

export function createDataset(from = FIRST_DATE, to = LAST_DATE): Dataset {
  const firstDay = toDay(from);
  const lastDay = toDay(to);
  const days = lastDay - firstDay + 1;
  const departments = DIMENSIONS.department.values.length;
  const channels = DIMENSIONS.channel.values.length;
  const rowsPerDay = STORES.length * departments * channels;
  const rows = days * rowsPerDay;
  const data: Dataset = {
    firstDay,
    lastDay,
    rows,
    rowsPerDay,
    day: new Uint16Array(rows),
    store: new Uint8Array(rows),
    department: new Uint8Array(rows),
    channel: new Uint8Array(rows),
    sales: new Int32Array(rows),
    units: new Int32Array(rows),
    orders: new Int32Array(rows),
    margin: new Int32Array(rows),
    returns: new Int32Array(rows),
  };

  const storeNoise = random(7);
  const storeScale = STORES.map((s) => (FORMAT_SCALE[s.format] as number) * (0.78 + storeNoise() * 0.5));
  const taste = STORES.map(() => DEPARTMENTS.map(() => 0.82 + storeNoise() * 0.36));
  const states = [...new Set(STORES.map((s) => s.state))];

  let i = 0;
  for (let d = 0; d < days; d++) {
    const day = firstDay + d;
    // Noise is seeded by the calendar day, so a shorter dataset contains exactly the same rows for the same days.
    const noise = random(day * 2654435761);
    const years = (day - toDay(FIRST_DATE)) / 365;
    const date = fromDay(day);
    const byDepartment = DEPARTMENTS.map((p) => seasonal(p.months, day));
    const byChannel = CHANNEL_SHARE.map(
      (share, c) => share * (1 + (CHANNEL_GROWTH_PER_YEAR[c] as number) * years) * (WEEKDAYS[c]?.[weekdayOf(day)] as number),
    );
    const events = new Map(
      states.map((state) => [state, DEPARTMENTS.map((_, p) => CHANNEL_SHARE.map((_, c) => event(date, state, p, c)))]),
    );
    for (let s = 0; s < STORES.length; s++) {
      const store = STORES[s] as (typeof STORES)[number];
      const weather = 0.94 + noise() * 0.12;
      for (let p = 0; p < departments; p++) {
        const profile = DEPARTMENTS[p] as Department;
        for (let c = 0; c < channels; c++) {
          const effect = events.get(store.state)?.[p]?.[c] as ReturnType<typeof event>;
          const online = c === 0 ? 1 : profile.online;
          const dollars =
            profile.sales *
            (storeScale[s] as number) *
            (taste[s]?.[p] as number) *
            (byDepartment[p] as number) *
            (byChannel[c] as number) *
            online *
            weather *
            effect.sales *
            (0.8 + noise() * 0.4);
          const units = Math.round((dollars / profile.price) * (0.94 + noise() * 0.12));
          const cents = units === 0 ? 0 : Math.round(dollars * 100);
          data.day[i] = d;
          data.store[i] = s;
          data.department[i] = p;
          data.channel[i] = c;
          data.sales[i] = cents;
          data.units[i] = units;
          data.orders[i] = units === 0 ? 0 : Math.max(1, Math.round(units / (profile.perOrder * (c === 0 ? 1 : 1.35))));
          data.margin[i] = Math.round(cents * profile.margin * effect.margin * (c === 2 ? 0.88 : 1) * (0.93 + noise() * 0.14));
          data.returns[i] = Math.round(cents * profile.returns * effect.returns * (c === 0 ? 1 : 1.4) * (0.5 + noise()));
          i++;
        }
      }
    }
  }
  return data;
}

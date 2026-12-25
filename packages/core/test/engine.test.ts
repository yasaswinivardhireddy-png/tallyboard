import { DatabaseSync } from 'node:sqlite';
import * as fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import { fromDay, previousRange, RANGE_PRESETS, resolveRange, toDay } from '../src/dates.ts';
import { createDataset, type Dataset, listRows, type QueryResult, QueryTooLargeError, runQuery } from '../src/engine/index.ts';
import {
  DIMENSION_IDS,
  DIMENSIONS,
  type DimensionId,
  dimension,
  GRAINS,
  MEASURE_IDS,
  type MeasureId,
  measure,
  STORES,
} from '../src/model.ts';
import type { QuerySpec } from '../src/spec.ts';

/**
 * The engine is checked against SQLite, which shares no code with it. Random queries run on both, over the same
 * rows, and every number has to agree.
 */

const FROM = '2026-10-01';
const TO = '2026-11-30';
let data: Dataset;
let db: DatabaseSync;

beforeAll(() => {
  data = createDataset(FROM, TO);
  db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE stores (id INTEGER PRIMARY KEY, store TEXT, state TEXT, region TEXT, format TEXT);
    CREATE TABLE facts (day TEXT, weekday TEXT, store_id INTEGER, department TEXT, channel TEXT, sales INTEGER, units INTEGER, orders INTEGER, margin INTEGER, returns INTEGER);`);
  const store = db.prepare('INSERT INTO stores VALUES (?, ?, ?, ?, ?)');
  for (const [i, s] of STORES.entries()) store.run(i, s.name, s.state, s.region, s.format);
  const fact = db.prepare('INSERT INTO facts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const weekdays = DIMENSIONS.weekday.values;
  db.exec('BEGIN');
  for (let i = 0; i < data.rows; i++) {
    const date = fromDay(data.firstDay + (data.day[i] as number));
    const weekday = weekdays[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7] as string;
    fact.run(
      date,
      weekday,
      data.store[i] as number,
      DIMENSIONS.department.values[data.department[i] as number] as string,
      DIMENSIONS.channel.values[data.channel[i] as number] as string,
      data.sales[i] as number,
      data.units[i] as number,
      data.orders[i] as number,
      data.margin[i] as number,
      data.returns[i] as number,
    );
  }
  db.exec('COMMIT');
  return () => db.close();
}, 60_000);

const PERIOD: Record<string, string> = {
  day: 'day',
  week: "date(day, '-' || ((strftime('%w', day) + 6) % 7) || ' days')",
  month: "date(day, 'start of month')",
  quarter: "date(day, 'start of month', '-' || ((strftime('%m', day) - 1) % 3) || ' months')",
};

function expression(id: MeasureId): string {
  const { of, format } = measure(id);
  if (typeof of === 'string') return `SUM(${of})${format === 'currency' ? ' / 100.0' : ''}`;
  return `CAST(SUM(${of.numerator}) AS REAL) / NULLIF(SUM(${of.denominator}), 0)${format === 'currency' ? ' / 100.0' : ''}`;
}

function runSql(spec: QuerySpec, from: string, to: string): Map<string, (number | null)[]> {
  const period = spec.grain ? `max(${PERIOD[spec.grain]}, '${from}')` : undefined;
  const groups = [...(period ? [period] : []), ...spec.dimensions];
  const where = [
    `day BETWEEN '${from}' AND '${to}'`,
    ...spec.filters.map((f) => `${f.dimension} IN (${f.values.map((v) => `'${v}'`).join(', ')})`),
  ];
  const sql = `SELECT ${[...groups.map((g, i) => `${g} AS g${i}`), ...spec.measures.map((m, i) => `${expression(m)} AS m${i}`)].join(', ')}
    FROM facts JOIN stores ON stores.id = store_id WHERE ${where.join(' AND ')}
    ${groups.length > 0 ? `GROUP BY ${groups.map((_, i) => i + 1).join(', ')}` : 'HAVING COUNT(*) > 0'}`;
  return new Map(
    db
      .prepare(sql)
      .all()
      .map((row) => [groups.map((_, i) => String(row[`g${i}`])).join('|'), spec.measures.map((_, i) => row[`m${i}`] as number | null)]),
  );
}

const range = fc.oneof(
  fc.constantFrom('last_7_days', 'last_28_days', 'last_90_days', 'this_month', 'last_month', 'all') as fc.Arbitrary<QuerySpec['range']>,
  fc
    .tuple(fc.integer({ min: 0, max: 60 }), fc.integer({ min: 0, max: 60 }))
    .map(([a, b]) => ({ from: fromDay(toDay(FROM) + Math.min(a, b)), to: fromDay(toDay(FROM) + Math.max(a, b)) })),
);
const filter = fc
  .constantFrom(...DIMENSION_IDS)
  .chain((id) => fc.subarray([...dimension(id).values], { minLength: 1 }).map((values) => ({ dimension: id, values })));
const specs: fc.Arbitrary<QuerySpec> = fc.record(
  {
    measures: fc.uniqueArray(fc.constantFrom(...MEASURE_IDS), { minLength: 1, maxLength: 4 }),
    dimensions: fc.uniqueArray(fc.constantFrom(...DIMENSION_IDS), { maxLength: 2 }),
    grain: fc.constantFrom(...GRAINS),
    range,
    filters: fc.uniqueArray(filter, { maxLength: 3, selector: (f) => f.dimension }),
  },
  { requiredKeys: ['measures', 'dimensions', 'range', 'filters'] },
);

describe('the query engine against SQLite', () => {
  it('gives the same groups and the same numbers for 300 random queries', () => {
    let groups = 0;
    fc.assert(
      fc.property(specs, (spec) => {
        let result: QueryResult | undefined;
        try {
          result = runQuery(data, spec);
        } catch (error) {
          if (!(error instanceof QueryTooLargeError)) throw error;
        }
        // One that is refused as too large is replaced, so that 300 are really compared.
        fc.pre(result !== undefined);
        const expected = runSql(spec, result.range.from, result.range.to);
        expect(result.rows.length).toBe(expected.size);
        for (const row of result.rows) {
          const key = [...(row.time ? [row.time] : []), ...row.keys].join('|');
          const sql = expected.get(key);
          expect(sql, `SQLite has no group "${key}"`).toBeDefined();
          row.values.forEach((value, i) => {
            const wanted = sql?.[i] as number | null;
            if (wanted === null) expect(value).toBeNull();
            else expect(Math.abs((value as number) - wanted)).toBeLessThanOrEqual(Math.abs(wanted) * 1e-12);
          });
          groups++;
        }
      }),
      { numRuns: 300, seed: 20261225 },
    );
    expect(groups).toBeGreaterThan(5000);
  }, 120_000);

  it('compares with the same query over the earlier dates', () => {
    const spec: QuerySpec = {
      measures: ['sales', 'margin_rate'],
      dimensions: ['state'],
      range: 'last_28_days',
      filters: [],
      compare: 'previous_period',
    };
    const result = runQuery(data, spec);
    expect(result.previousRange).toEqual({ from: '2026-10-06', to: '2026-11-02' });
    const expected = runSql(spec, '2026-10-06', '2026-11-02');
    for (const row of result.rows) {
      const sql = expected.get(row.keys.join('|')) as number[];
      expect(row.previous?.[0]).toBeCloseTo(sql[0] as number, 6);
      expect(row.previous?.[1]).toBeCloseTo(sql[1] as number, 10);
    }
  });
});

describe('comparisons', () => {
  const daily: QuerySpec = {
    measures: ['sales'],
    dimensions: [],
    grain: 'day',
    range: { from: '2026-11-16', to: '2026-11-30' },
    filters: [],
    compare: 'previous_period',
  };

  it('puts a Monday next to a Monday, and still compares the totals with the 15 days before', () => {
    const result = runQuery(data, daily);
    const { compare: _, ...plain } = daily;
    const threeWeeksBefore = runQuery(data, { ...plain, range: { from: '2026-10-26', to: '2026-11-09' } });
    expect(result.rows.map((row) => row.previous)).toEqual(threeWeeksBefore.rows.map((row) => row.values));
    expect(result.previousRange).toEqual({ from: '2026-11-01', to: '2026-11-15' });
    expect(result.totals.previous).toEqual(runQuery(data, { ...plain, range: { from: '2026-11-01', to: '2026-11-15' } }).totals.values);
  });

  it.each([
    ['are not in the data at all', { ...daily, compare: 'previous_year' }],
    ['are only partly in the data', { ...daily, range: { from: '2026-10-20', to: '2026-11-30' } }],
  ] as [string, QuerySpec][])('leaves out a comparison with dates that %s', (_, spec) => {
    const result = runQuery(data, spec);
    expect(result.previousRange).toBeUndefined();
    expect(result.totals.previous).toBeUndefined();
    expect(result.rows.every((row) => row.previous === undefined)).toBe(true);
  });

  it('draws no earlier days when moving them to the same weekday would leave the data', () => {
    const result = runQuery(data, { ...daily, range: { from: '2026-11-01', to: '2026-11-30' } });
    expect(result.previousRange).toEqual({ from: '2026-10-02', to: '2026-10-31' });
    expect(result.rows.every((row) => row.previous === undefined)).toBe(true);
  });
});

describe('limits', () => {
  it('does no extra work for dates far outside the data', () => {
    const spec: QuerySpec = { measures: ['sales'], dimensions: ['region'], grain: 'day', range: 'all', filters: [] };
    const all = runQuery(data, spec);
    const endless = runQuery(data, { ...spec, range: { from: '0100-01-01', to: '9999-12-31' } });
    expect({ ...endless, elapsedMs: 0 }).toEqual({ ...all, elapsedMs: 0 });
    expect(runQuery(data, { ...spec, range: { from: '0100-01-01', to: '0200-01-01' } }).rows).toEqual([]);
  });

  it('refuses a query with too many groups before it builds them', () => {
    expect(() =>
      runQuery(data, { measures: ['sales'], dimensions: ['store', 'department'], grain: 'day', range: 'all', filters: [] }),
    ).toThrow(QueryTooLargeError);
  });
});

describe('ranking', () => {
  const base: QuerySpec = { measures: ['sales'], dimensions: ['store'], range: 'last_28_days', filters: [] };

  it('puts the highest first and keeps the number of groups before the limit', () => {
    const result = runQuery(data, { ...base, limit: 5 });
    const values = result.rows.map((r) => r.values[0] as number);
    expect(values).toHaveLength(5);
    expect(values).toEqual(values.toSorted((a, b) => b - a));
    expect(result.groups).toBe(60);
  });

  it('puts the lowest first when asked', () => {
    const result = runQuery(data, { ...base, sort: { by: 'sales', direction: 'asc' }, limit: 3 });
    const all = runQuery(data, base).rows.map((r) => r.values[0] as number);
    expect(result.rows.map((r) => r.values[0])).toEqual(all.toReversed().slice(0, 3));
  });

  it('keeps every month of the top departments, not the top months', () => {
    const top = runQuery(data, { ...base, dimensions: ['department'], limit: 3 }).rows.map((r) => r.keys[0]);
    const result = runQuery(data, { ...base, dimensions: ['department'], grain: 'week', limit: 3 });
    expect(new Set(result.rows.map((r) => r.keys[0]))).toEqual(new Set(top));
    expect(result.rows).toHaveLength(3 * new Set(result.rows.map((r) => r.time)).size);
  });

  it('keeps weekdays in calendar order, but ranks them for a "top 3"', () => {
    const week = runQuery(data, { ...base, dimensions: ['weekday'] }).rows;
    expect(week.map((r) => r.keys[0])).toEqual(DIMENSIONS.weekday.values);
    const best = week.toSorted((a, b) => (b.values[0] as number) - (a.values[0] as number)).slice(0, 3);
    expect(runQuery(data, { ...base, dimensions: ['weekday'], limit: 3 }).rows).toEqual(best);
  });
});

describe('totals', () => {
  it('computes a rate from the sums and does not average the rates of the groups', () => {
    const result = runQuery(data, { measures: ['margin_rate', 'margin', 'sales'], dimensions: ['department'], range: 'all', filters: [] });
    const [rate, margin, sales] = result.totals.values as [number, number, number];
    expect(rate).toBeCloseTo(margin / sales, 12);
    const average = result.rows.reduce((sum, r) => sum + (r.values[0] as number), 0) / result.rows.length;
    expect(Math.abs(rate - average)).toBeGreaterThan(0.005);
  });

  it('has no rows and no rate when nothing matches', () => {
    const result = runQuery(data, {
      measures: ['sales', 'margin_rate'],
      dimensions: ['store'],
      range: { from: '2020-01-01', to: '2020-01-31' },
      filters: [],
    });
    expect(result.rows).toEqual([]);
    expect(result.totals.values).toEqual([0, null]);
  });
});

describe('raw rows', () => {
  const sort = { by: 'sales', direction: 'desc' } as const;

  it('pages through every matching row once, in order', () => {
    const filters = [
      { dimension: 'state' as DimensionId, values: ['Texas'] },
      { dimension: 'channel' as DimensionId, values: ['Delivery'] },
    ];
    const seen: number[] = [];
    const ids = new Set<number>();
    let cursor: string | undefined;
    let total = 0;
    do {
      const page = listRows(data, { range: 'last_28_days', filters, sort, limit: 97, cursor });
      for (const row of page.rows) {
        expect(row.state).toBe('Texas');
        expect(row.channel).toBe('Delivery');
        seen.push(row.sales);
        ids.add(row.id);
      }
      total = page.total;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(total).toBe(28 * 5 * 10);
    expect(ids.size).toBe(total);
    expect(seen).toEqual(seen.toSorted((a, b) => b - a));
  });

  it('counts the rows that a combined weekday and store filter keeps', () => {
    const filters = [
      { dimension: 'weekday' as DimensionId, values: ['Sunday'] },
      { dimension: 'region' as DimensionId, values: ['West'] },
      { dimension: 'format' as DimensionId, values: ['Express'] },
    ];
    const page = listRows(data, { range: 'last_28_days', filters, sort: { by: 'date', direction: 'asc' }, limit: 500 });
    const express = STORES.filter((s) => s.region === 'West' && s.format === 'Express').length;
    expect(page.total).toBe(4 * express * 10 * 3);
    expect(page.rows.every((r) => new Date(`${r.date}T00:00:00Z`).getUTCDay() === 0)).toBe(true);
  });
});

describe('dates', () => {
  const first = toDay('2024-12-01');
  const today = toDay('2026-11-30');
  const iso = (r: readonly [number, number]) => r.map(fromDay);

  it.each([
    ['last_month', ['2026-10-01', '2026-10-31']],
    ['this_quarter', ['2026-10-01', '2026-11-30']],
    ['last_quarter', ['2026-07-01', '2026-09-30']],
    ['this_year', ['2026-01-01', '2026-11-30']],
    ['last_year', ['2025-01-01', '2025-12-31']],
    ['last_12_months', ['2025-12-01', '2026-11-30']],
  ] as const)('resolves %s', (preset, expected) => {
    expect(iso(resolveRange(preset, first, today))).toEqual(expected);
  });

  it('compares a whole month with a whole month, even when their lengths differ', () => {
    const march = [toDay('2026-03-01'), toDay('2026-03-31')] as const;
    expect(iso(previousRange('last_month', march, 'previous_period'))).toEqual(['2026-02-01', '2026-02-28']);
    expect(iso(previousRange('last_month', [toDay('2028-02-01'), toDay('2028-02-29')], 'previous_year'))).toEqual([
      '2027-02-01',
      '2027-02-28',
    ]);
  });

  it('compares Black Friday with Black Friday, and not with the same date', () => {
    const friday = { from: '2026-11-27', to: '2026-11-27' };
    expect(previousRange(friday, [toDay(friday.from), toDay(friday.to)], 'previous_year').map(fromDay)).toEqual([
      '2025-11-28',
      '2025-11-28',
    ]);
  });

  it('never returns a range that ends before it starts', () => {
    fc.assert(
      fc.property(fc.constantFrom(...RANGE_PRESETS), fc.integer({ min: toDay('2025-06-01'), max: toDay('2030-12-31') }), (preset, day) => {
        const current = resolveRange(preset, first, day);
        expect(current[0]).toBeLessThanOrEqual(current[1]);
        for (const compare of ['previous_period', 'previous_year'] as const) {
          const before = previousRange(preset, current, compare);
          expect(before[0]).toBeLessThanOrEqual(before[1]);
          expect(before[1]).toBeLessThanOrEqual(current[1]);
        }
      }),
    );
  });
});

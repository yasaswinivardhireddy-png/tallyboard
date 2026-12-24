import type { Dashboard, QuerySpec, Widget } from '@tallyboard/core';
import { SEED_DASHBOARDS } from '@tallyboard/core/service';
import { describe, expect, it } from 'vitest';
import { insertWidget, moveWidget, removeWidget, updateWidget } from '@/features/dashboards/changes';
import { tidy } from '@/features/explore/query-builder';
import { csvCell, toCsv } from '@/lib/csv';
import { readScope, readSpec, specLink, toggleValue, writeScope } from '@/lib/url-state';
import { pageName } from '@/lib/vitals';

const defaults = { range: 'last_90_days', compare: 'previous_year' } as const;

describe('the address of a view', () => {
  it('can be written and read back', () => {
    const scope = {
      range: { from: '2026-08-01', to: '2026-08-31' },
      compare: 'previous_period' as const,
      filters: [
        { dimension: 'state' as const, values: ['Texas', 'California'] },
        { dimension: 'department' as const, values: ['Health & Beauty'] },
      ],
    };
    const written = writeScope(new URLSearchParams('keep=1'), scope).toString();
    expect(written).toContain('keep=1');
    expect(readScope(new URLSearchParams(written), defaults)).toEqual(scope);
  });

  it('falls back to the defaults of the dashboard', () => {
    expect(readScope(new URLSearchParams(), defaults)).toEqual({ ...defaults, filters: [] });
    expect(readScope(new URLSearchParams('compare=none'), defaults).compare).toBeUndefined();
  });

  it('ignores anything in it that is not real', () => {
    const scope = readScope(new URLSearchParams('range=2026-13-01..x&state=Atlantis&state=Ohio&compare=<script>'), defaults);
    expect(scope).toEqual({ ...defaults, filters: [{ dimension: 'state', values: ['Ohio'] }] });
  });

  it('keeps a whole query in a link', () => {
    const spec: QuerySpec = { measures: ['basket'], dimensions: ['channel'], grain: 'week', range: 'this_year', filters: [] };
    expect(readSpec(new URL(specLink(spec), 'http://test').searchParams)).toEqual(spec);
    expect(readSpec(new URLSearchParams('q={"measures":["salary"]}')).measures).toEqual(['sales']);
    expect(readSpec(new URLSearchParams('q=not json')).measures).toEqual(['sales']);
  });

  it('switches a value on and off', () => {
    const once = toggleValue([], 'state', 'Texas');
    const twice = toggleValue(once, 'state', 'Ohio');
    expect(twice).toEqual([{ dimension: 'state', values: ['Texas', 'Ohio'] }]);
    expect(toggleValue(toggleValue(twice, 'state', 'Texas'), 'state', 'Ohio')).toEqual([]);
  });
});

describe('a downloaded file', () => {
  it.each([
    ['=HYPERLINK("http://evil.example")', '"\'=HYPERLINK(""http://evil.example"")"'],
    ['+1', "'+1"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['Health & Beauty', 'Health & Beauty'],
    ['a,b', '"a,b"'],
    [-12.5, '-12.5'],
    [null, ''],
  ])('writes %s as %s', (value, expected) => {
    expect(csvCell(value)).toBe(expected);
  });

  it('separates rows the way spreadsheets expect', () => {
    expect(
      toCsv([
        ['A', 'B'],
        [1, null],
      ]),
    ).toBe('A,B\r\n1,');
  });
});

describe('changes to a dashboard', () => {
  const dashboard: Dashboard = { ...(SEED_DASHBOARDS[1] as (typeof SEED_DASHBOARDS)[number]), version: 1, updatedAt: '' };
  const ids = (d: Dashboard) => d.widgets.map((w) => w.id);
  const [first, second, third] = ids(dashboard) as [string, string, string];

  it('moves a chart and stops at both ends', () => {
    expect(ids(moveWidget(third, -1)(dashboard))).toEqual([first, third, second]);
    expect(ids(moveWidget(first, -1)(dashboard))).toEqual([first, second, third]);
    expect(ids(moveWidget(third, 1)(dashboard))).toEqual([first, second, third]);
  });

  it('puts a removed chart back where it was', () => {
    const removed = dashboard.widgets[1] as Widget;
    expect(ids(insertWidget(removed, 1)(removeWidget(second)(dashboard)))).toEqual([first, second, third]);
  });

  it('does nothing for a chart that someone else has removed', () => {
    const without = removeWidget(second)(dashboard);
    expect(moveWidget(second, 1)(without)).toBe(without);
    expect(ids(updateWidget(second, { size: 'large' })(without))).toEqual([first, third]);
  });
});

describe('small helpers', () => {
  it('drops a ranking when there is nothing left to rank', () => {
    const spec: QuerySpec = {
      measures: ['margin'],
      dimensions: [],
      range: 'all',
      filters: [],
      limit: 5,
      sort: { by: 'margin', direction: 'asc' },
    };
    expect(tidy(spec)).toEqual({ measures: ['margin'], dimensions: [], range: 'all', filters: [] });
    expect(tidy({ ...spec, dimensions: ['store'], measures: ['sales'] }).sort).toEqual({ by: 'sales', direction: 'asc' });
  });

  it('measures all dashboards as one page', () => {
    expect([pageName('/dashboards/3f2a-9'), pageName('/explore')]).toEqual(['/dashboards/:id', '/explore']);
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import { ApiError, createApi, type Transport } from '../src/api.ts';
import { ground, interpret, jaroWinkler, readWithRules } from '../src/ask/index.ts';
import { askLanguageModel, type Draft, draftJsonSchema, EXAMPLES } from '../src/ask/language-model.ts';
import { canonicalSpec } from '../src/canonical.ts';
import { chartsFor, toGrid, toSeries } from '../src/charts.ts';
import { describeFilter, describeRange, describeResult, describeSpec } from '../src/describe.ts';
import { createDataset, type Dataset, runQuery } from '../src/engine/index.ts';
import { changeOf, formatPeriod, formatValue } from '../src/format.ts';
import { createService, memoryStore, USERS } from '../src/service/index.ts';
import type { User } from '../src/service/types.ts';
import { type Dashboard, type QuerySpec, querySpecSchema } from '../src/spec.ts';
import { DEVELOPMENT, HELD_OUT } from './ask-cases.ts';
import { mistakes, TODAY } from './ask-score.ts';

let data: Dataset;
beforeAll(() => {
  data = createDataset('2026-10-01', '2026-11-30');
});

const [analyst, westManager] = USERS as [User, User];
const base: QuerySpec = { measures: ['sales'], dimensions: ['region'], range: 'last_28_days', filters: [] };

describe('query specs', () => {
  it('gives equal queries the same canonical form', () => {
    const a = canonicalSpec({
      ...base,
      filters: [
        { dimension: 'state', values: ['Texas', 'Ohio'] },
        { dimension: 'channel', values: ['Pickup'] },
      ],
    });
    const b = canonicalSpec({
      ...base,
      filters: [
        { dimension: 'channel', values: ['Pickup'] },
        { dimension: 'state', values: ['Ohio', 'Texas', 'Ohio'] },
      ],
    });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('drops a filter that keeps everything', () => {
    expect(canonicalSpec({ ...base, filters: [{ dimension: 'channel', values: ['Delivery', 'Pickup', 'In store'] }] }).filters).toEqual([]);
  });

  it('keeps nothing when two filters have no value in common', () => {
    const { filters } = canonicalSpec({
      ...base,
      filters: [
        { dimension: 'state', values: ['Texas'] },
        { dimension: 'state', values: ['Ohio'] },
      ],
    });
    expect(filters).toEqual([{ dimension: 'state', values: [] }]);
    expect(querySpecSchema.safeParse({ ...base, filters }).success).toBe(true);
    expect(runQuery(data, { ...base, filters }).rows).toEqual([]);
  });

  it.each([
    ['an unknown measure', { ...base, measures: ['salary'] }],
    ['an unknown value', { ...base, filters: [{ dimension: 'state', values: ["Texas' OR 1=1 --"] }] }],
    ['an unknown property', { ...base, sql: 'DROP TABLE facts' }],
    ['a date that does not exist', { ...base, range: { from: '2026-02-30', to: '2026-03-01' } }],
    ['dates in the wrong order', { ...base, range: { from: '2026-03-02', to: '2026-03-01' } }],
    ['no measure', { ...base, measures: [] }],
    ['three dimensions', { ...base, dimensions: ['region', 'state', 'store'] }],
  ])('rejects %s', (_, spec) => {
    expect(querySpecSchema.safeParse(spec).success).toBe(false);
  });
});

describe('questions in plain English', () => {
  it('reads nearly every question in the development set', () => {
    const wrong = DEVELOPMENT.filter((item) => mistakes(item, interpret(item[0], TODAY).spec).length > 0).map(([question]) => question);
    expect(wrong).toEqual(['What share of sales is margin in Fresh Produce last month?']);
    // What the rules call certain is right. Everything else goes to the language model, when there is one.
    const certain = DEVELOPMENT.filter(([question]) => readWithRules(question, TODAY).isCertain);
    expect(certain.filter((item) => mistakes(item, interpret(item[0], TODAY).spec).length > 0)).toEqual([]);
    expect(certain.length / DEVELOPMENT.length).toBeGreaterThan(0.75);
  });

  it('reads most of the questions that it was not written for', () => {
    const correct = HELD_OUT.filter((item) => mistakes(item, interpret(item[0], TODAY).spec).length === 0).length;
    expect(correct / HELD_OUT.length).toBeGreaterThanOrEqual(0.85);
  });

  it('always returns a query that the server accepts, whatever is typed', () => {
    const noise = [
      '',
      '   ',
      'by by by',
      'top 999 stores by',
      '🛒 sales 🛒',
      "'; DROP TABLE sales; --",
      '<img src=x onerror=alert(1)> sales',
      'a'.repeat(300),
      'last 0 days sales',
      'q9 sales 9999',
    ];
    for (const question of [...noise, ...HELD_OUT.map(([q]) => q)]) {
      const { spec } = interpret(question, TODAY);
      if (spec) expect(querySpecSchema.safeParse(spec).success, question).toBe(true);
    }
  });

  it('says what it corrected and what it assumed', () => {
    expect(interpret('sales in Californa', TODAY).notes).toEqual([
      'Read "californa" as California.',
      'No dates were given, so this shows the last 90 days.',
    ]);
  });

  it.each([
    ['sales from December to January', { from: '2025-12-01', to: '2026-01-31' }],
    ['sales since December', { from: '2025-12-01', to: '2026-11-30' }],
    ['sales from 2026-03-31 to 2026-03-01', { from: '2026-03-01', to: '2026-03-31' }],
    ['sales from 2026-02-30 to 2026-03-10', 'last_90_days'],
    ['sales in May 9999', { from: '2026-05-01', to: '2026-05-31' }],
    ['sales last summer', { from: '2026-06-01', to: '2026-08-31' }],
    ['sales in winter', { from: '2025-12-01', to: '2026-02-28' }],
    ['sales in fall 2025', { from: '2025-09-01', to: '2025-11-30' }],
    ['sales last november', { from: '2025-11-01', to: '2025-11-30' }],
    ['black friday sales', { from: '2026-11-27', to: '2026-11-27' }],
    ['sales on the black friday weekend 2025', { from: '2025-11-28', to: '2025-12-01' }],
    ['toys at christmas', { from: '2025-12-01', to: '2025-12-25' }],
  ])('reads the dates in "%s"', (question, range) => {
    expect(interpret(question, TODAY).spec?.range).toEqual(range);
  });

  it('understands "sell" and "make" as sales, but only in a question about the business', () => {
    expect(interpret('How much did we sell in October?', TODAY).spec).toMatchObject({ measures: ['sales'], dimensions: [] });
    expect(interpret('How much money did we make last month?', TODAY).spec).toMatchObject({ measures: ['sales'], range: 'last_month' });
    expect(interpret('Who sold the Mona Lisa?', TODAY).spec).toBeNull();
    expect(interpret('Make me a sandwich', TODAY).spec).toBeNull();
  });

  it('puts two places side by side when they are compared', () => {
    expect(interpret('Compare Texas and California', TODAY).spec).toMatchObject({ dimensions: ['state'] });
    expect(interpret('Orders in Dallas vs Houston this month', TODAY).spec).toMatchObject({ dimensions: ['store'], measures: ['orders'] });
    expect(interpret('Sales in Texas and California', TODAY).spec).toMatchObject({ dimensions: [] });
    // Not a comparison with last week.
    const week = interpret('Sales on weekends vs weekdays', TODAY).spec;
    expect(week).toMatchObject({ dimensions: ['weekday'] });
    expect(week?.compare).toBeUndefined();
  });

  it('shows change over time when a question is about a rise or a fall', () => {
    expect(interpret('Why did sales drop in Texas in August?', TODAY).spec).toMatchObject({ grain: 'day', range: { from: '2026-08-01' } });
    expect(interpret('Which day had the most orders last month?', TODAY).spec).toMatchObject({ grain: 'day', measures: ['orders'] });
    expect(interpret('What was the busiest day in October?', TODAY).spec).toMatchObject({ grain: 'day', measures: ['orders'] });
    expect(interpret('Busiest day of the week', TODAY).spec).toMatchObject({ dimensions: ['weekday'], measures: ['orders'] });
  });

  it('says that it does not know products or the future', () => {
    const garden = interpret('garden products sales', TODAY);
    expect(garden.spec).toMatchObject({ dimensions: [], filters: [{ dimension: 'department', values: ['Home & Garden'] }] });
    const top = interpret('Top 5 products by sales', TODAY);
    expect(top.spec).toMatchObject({ dimensions: ['department'], limit: 5 });
    expect(top.notes[0]).toBe('There is no data for single products, so this shows departments.');
    expect(interpret('Sales forecast for next month', TODAY)).toEqual({
      spec: null,
      notes: ['The data only has the past. It says nothing about the future.'],
      source: 'rules',
    });
  });

  it.each(['Which 3 stores have the most returns?', '3 stores with the most returns', 'the 3 stores that had the most returns'])(
    'finds the number in "%s"',
    (question) => {
      expect(interpret(question, TODAY).spec).toMatchObject({ measures: ['returns'], dimensions: ['store'], limit: 3 });
    },
  );

  it('scores similar words like the published examples', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('dwayne', 'duane')).toBeCloseTo(0.84, 2);
    expect(jaroWinkler('dixon', 'dicksonx')).toBeCloseTo(0.813, 3);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
  });
});

describe('replies of a language model', () => {
  const draft: Draft = {
    answerable: true,
    measures: ['sales'],
    dimensions: ['state'],
    grain: 'none',
    range: 'last_month',
    from: '',
    to: '',
    filters: [],
    compare: 'none',
    order: 'none',
    limit: 0,
  };

  it('fixes the spelling of a value and moves it to the right dimension', () => {
    const { spec, notes } = ground(
      { ...draft, filters: [{ dimension: 'state', values: ['Californa', 'Houston'], exclude: false }] },
      TODAY,
    );
    expect(notes).toEqual(['Read "Californa" as California.']);
    expect(spec?.filters).toEqual([
      { dimension: 'state', values: ['California'] },
      { dimension: 'store', values: ['Houston'] },
    ]);
  });

  it('drops a split that has only one value left', () => {
    const texas = { dimension: 'state' as const, values: ['Texas'], exclude: false };
    expect(ground({ ...draft, filters: [texas] }, TODAY).spec?.dimensions).toEqual([]);
    const both = { ...texas, values: ['Texas', 'Ohio'] };
    expect(ground({ ...draft, filters: [both] }, TODAY).spec?.dimensions).toEqual(['state']);
  });

  it('joins two filters for the same dimension, which would cancel each other out', () => {
    const { spec } = ground(
      {
        ...draft,
        filters: [
          { dimension: 'state', values: ['Texas'], exclude: false },
          { dimension: 'state', values: ['Ohio'], exclude: false },
        ],
      },
      TODAY,
    );
    expect(spec?.filters).toEqual([{ dimension: 'state', values: expect.arrayContaining(['Texas', 'Ohio']) }]);
  });

  it('reports a value that does not exist and never passes it on', () => {
    const { spec, notes } = ground({ ...draft, filters: [{ dimension: 'state', values: ['Narnia'], exclude: false }] }, TODAY);
    expect(spec?.filters).toEqual([]);
    expect(notes).toEqual(['There is no state called "Narnia", so it was ignored.']);
  });

  it('ranks returns the right way round for "worst"', () => {
    const returns = ground({ ...draft, measures: ['returns'], order: 'worst', limit: 3 }, TODAY).spec;
    expect(returns).toMatchObject({ limit: 3 });
    expect(returns?.sort).toBeUndefined();
    expect(ground({ ...draft, order: 'worst', limit: 3 }, TODAY).spec?.sort).toEqual({ by: 'sales', direction: 'asc' });
  });

  it('shows the model only examples that are filled in correctly and are not used to measure it', () => {
    const measured = new Set([...DEVELOPMENT, ...HELD_OUT].map(([question]) => question.toLowerCase()));
    for (const [question, form] of EXAMPLES) {
      expect(measured.has(question.toLowerCase()), question).toBe(false);
      // The dates of the form have to be right by themselves, without the ones that code finds.
      expect(ground(form, TODAY).spec, question).toEqual(interpret(question, TODAY).spec);
    }
  });

  it('counts the days itself and does not trust the dates of the model', async () => {
    const wrong = JSON.stringify({ ...draft, range: 'custom', from: '2026-11-01', to: '2026-11-20', grain: 'auto' });
    const { spec } = await askLanguageModel('sales trend for the last 3 weeks', TODAY, async () => wrong, AbortSignal.timeout(1000));
    expect(spec).toMatchObject({ range: { from: '2026-11-10', to: '2026-11-30' }, grain: 'day' });
  });

  it('is told which names a question has, with their spelling fixed', async () => {
    let asked = '';
    const { notes } = await askLanguageModel(
      'Sales in Californa and Texas without toys',
      TODAY,
      async ({ question }) => {
        asked = question;
        return JSON.stringify(draft);
      },
      AbortSignal.timeout(1000),
    );
    expect(asked).toBe('Sales in Californa and Texas without toys\nNames in it: state: Texas, California; department: without Toys');
    expect(notes).toEqual(['Read "californa" as California.']);
  });

  it('lists every allowed measure in the schema that the model has to follow', () => {
    expect(JSON.stringify(draftJsonSchema)).toContain('"margin_rate"');
  });
});

describe('the service', () => {
  const create = (complete?: Parameters<typeof createService>[0]['complete']) =>
    createService({ dataset: data, dashboards: memoryStore(), complete });
  const query = (spec: QuerySpec) => ({ method: 'GET', path: '/api/query', search: `?q=${encodeURIComponent(JSON.stringify(spec))}` });

  it('limits a regional manager to their region, even when they ask for more', async () => {
    const service = create();
    const all = (await service(westManager, query(base))).body as ReturnType<typeof runQuery>;
    expect(all.rows.map((r) => r.keys[0])).toEqual(['West']);
    const texas = (await service(westManager, query({ ...base, filters: [{ dimension: 'state', values: ['Texas'] }] }))).body as ReturnType<
      typeof runQuery
    >;
    expect(texas.rows).toEqual([]);
    const rows = await service(westManager, {
      method: 'GET',
      path: '/api/rows',
      search: `?q=${encodeURIComponent(JSON.stringify({ range: 'last_7_days', filters: [], sort: { by: 'date', direction: 'desc' }, limit: 500 }))}`,
    });
    expect(new Set((rows.body as { rows: { state: string }[] }).rows.map((r) => r.state))).toEqual(
      new Set(['California', 'Washington', 'Arizona']),
    );
  });

  it('answers "not modified" for the same question, but not to another person', async () => {
    const service = create();
    const first = await service(analyst, query(base));
    const again = await service(analyst, { ...query(base), ifNoneMatch: first.etag });
    expect(again.status).toBe(304);
    const other = await service(westManager, { ...query(base), ifNoneMatch: first.etag });
    expect(other.status).toBe(200);
  });

  it('keeps the dashboards of two people apart', async () => {
    const service = create();
    await service(analyst, { method: 'DELETE', path: '/api/dashboards/returns', search: '' });
    const mine = (await service(analyst, { method: 'GET', path: '/api/dashboards', search: '' })).body as unknown[];
    const theirs = (await service(westManager, { method: 'GET', path: '/api/dashboards', search: '' })).body as unknown[];
    expect([mine.length, theirs.length]).toEqual([2, 3]);
  });

  it('asks the language model only what the rules do not understand, and uses rules when it fails', async () => {
    const good = create(
      async () =>
        '```json\n{"answerable":true,"measures":["units"],"dimensions":[],"grain":"none","range":"all","from":"","to":"","filters":[],"compare":"none","order":"none","limit":0}\n```',
    );
    const ask = { method: 'POST', path: '/api/ask', search: '', body: { question: 'units flogged' } };
    expect((await good(analyst, ask)).body).toMatchObject({ source: 'model', spec: { measures: ['units'], range: 'all' } });
    expect((await good(analyst, { ...ask, body: { question: 'units sold' } })).body).toMatchObject({ source: 'rules' });
    const hostile = create(async () => '{"answerable":true,"measures":["passwords"]}');
    expect((await hostile(analyst, ask)).body).toMatchObject({ source: 'rules', spec: { measures: ['units'] } });
  });

  it('refuses a query that would give more rows than anyone can read', async () => {
    const { status, body } = await create()(analyst, query({ ...base, dimensions: ['store', 'department'], grain: 'day', range: 'all' }));
    expect(status).toBe(400);
    expect(body).toEqual({
      error: { code: 'too_large', message: 'This could give 36,600 rows. Use fewer splits, fewer dates or longer periods.' },
    });
  });

  it('refuses a question when neither the rules nor the model found anything in it', async () => {
    const eager = create(
      async () =>
        '{"answerable":true,"measures":["sales"],"dimensions":[],"filters":[],"grain":"none","range":"last_90_days","from":"","to":"","compare":"none","order":"none","limit":0}',
    );
    const { body } = await eager(analyst, { method: 'POST', path: '/api/ask', search: '', body: { question: 'Tell me a joke' } });
    expect(body).toMatchObject({
      spec: null,
      notes: ['I can only answer questions about sales, units, orders, margin, returns and baskets.'],
    });
  });

  it('summarizes page speed by the 75th percentile', async () => {
    const service = create();
    const values = [1000, 1200, 1400, 6000].map((value) => ({ name: 'LCP', value, page: '/' }));
    expect((await service(analyst, { method: 'POST', path: '/api/vitals', search: '', body: values })).status).toBe(204);
    const summary = (await service(analyst, { method: 'GET', path: '/api/vitals', search: '' })).body;
    expect(summary).toContainEqual({ name: 'LCP', p75: 1400, samples: 4, rating: 'good' });
  });

  it.each([
    ['GET', '/api/nothing', 404],
    ['GET', '/api/query', 400],
    ['GET', '/api/dashboards/none', 404],
    ['GET', '/api/dashboards/a/b', 404],
    ['POST', '/api/ask', 400],
  ])('answers %s %s with %i', async (method, path, status) => {
    expect((await create()(analyst, { method, path, search: '' })).status).toBe(status);
  });
});

describe('the API client', () => {
  /** Runs the real service behind the client, without HTTP. */
  function connect() {
    const service = createService({ dataset: data, dashboards: memoryStore() });
    const transport: Transport = async (path, init) => {
      const url = new URL(path, 'http://test');
      if (url.pathname === '/api/session') return Response.json({ user: analyst, users: [], csrfToken: 'token' });
      const result = await service(analyst, {
        method: init.method,
        path: url.pathname,
        search: url.search,
        body: init.body && JSON.parse(init.body),
        ifMatch: init.headers['if-match'],
      });
      return result.status === 204 ? new Response(null, { status: 204 }) : Response.json(result.body, { status: result.status });
    };
    return { first: createApi(transport), second: createApi(transport) };
  }
  const rename = (name: string) => (d: Dashboard) => ({ ...d, name });
  const describeAs = (description: string) => (d: Dashboard) => ({ ...d, description });

  it('keeps both edits when two tabs change the same dashboard', async () => {
    const { first, second } = connect();
    await Promise.all([first.dashboard('overview'), second.dashboard('overview')]);
    await first.changeDashboard('overview', rename('Renamed in tab one'));
    const saved = await second.changeDashboard('overview', describeAs('Described in tab two'));
    expect(saved).toMatchObject({ name: 'Renamed in tab one', description: 'Described in tab two', version: 3 });
  });

  it('turns an error reply into an ApiError with the message of the server', async () => {
    const { first } = connect();
    await expect(first.dashboard('missing')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      message: 'This dashboard does not exist.',
    });
  });

  it('starts one new session when the old one has ended, and repeats the requests', async () => {
    let isSignedIn = false;
    const seen: string[] = [];
    const api = createApi(async (path, init) => {
      seen.push(`${init.method} ${path}`);
      if (path === '/api/session') {
        isSignedIn = true;
        return Response.json({ user: analyst, users: [], csrfToken: 'fresh' });
      }
      if (!isSignedIn) return Response.json({ error: { code: 'signed_out', message: 'Your session has ended.' } }, { status: 401 });
      return Response.json([]);
    });
    await Promise.all([api.dashboards(), api.vitals(), api.info()]);
    expect(seen.filter((request) => request === 'GET /api/session')).toHaveLength(1);
    expect(seen).toHaveLength(7);
  });

  it('notices that another tab has changed the account, and saves nothing under the new name', async () => {
    let account = analyst;
    const saved: string[] = [];
    const api = createApi(async (path, { method, headers }) => {
      if (path === '/api/session') return Response.json({ user: account, users: [], csrfToken: `token of ${account.id}` });
      if (headers['x-csrf-token'] !== `token of ${account.id}`) {
        return Response.json({ error: { code: 'csrf', message: 'Your session has changed.' } }, { status: 403 });
      }
      if (method !== 'GET') saved.push(account.id);
      return Response.json([]);
    });
    const people: string[] = [];
    api.onSession(({ user }) => people.push(user.name));
    await api.dashboards();
    account = westManager;
    await expect(api.deleteDashboard('overview')).rejects.toMatchObject({
      code: 'account_changed',
      message: 'This browser now uses the account of Luis Ortega.',
    });
    expect(saved).toEqual([]);
    expect(people).toEqual(['Maya Chen', 'Luis Ortega']);
    await api.deleteDashboard('overview');
    expect(saved).toEqual(['luis']);
  });

  it('gives up when a new session does not help', async () => {
    const api = createApi(async (path) =>
      path === '/api/session'
        ? Response.json({ user: analyst, users: [], csrfToken: 'x' })
        : Response.json({ error: { code: 'signed_out', message: 'Your session has ended.' } }, { status: 401 }),
    );
    await expect(api.dashboards()).rejects.toMatchObject({ status: 401 });
  });

  it('explains a lost connection', async () => {
    const api = createApi(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(api.info()).rejects.toBeInstanceOf(ApiError);
    await expect(api.info()).rejects.toMatchObject({ code: 'offline' });
  });
});

describe('charts', () => {
  it('never offers to stack rates', () => {
    expect(chartsFor({ ...base, dimensions: ['channel'], grain: 'month' })).toEqual(['line', 'area', 'heatmap', 'table']);
    expect(chartsFor({ ...base, measures: ['margin_rate'], dimensions: ['channel'], grain: 'month' })).toEqual([
      'line',
      'heatmap',
      'table',
    ]);
  });

  it('leaves out the week that has only just started, and says so', () => {
    const spec: QuerySpec = { ...base, dimensions: [], grain: 'week', range: 'all' };
    const result = runQuery(data, spec);
    const view = toSeries(spec, result);
    // 1 October 2026 is a Thursday and 30 November is a Monday, so both ends are cut off.
    expect([result.rows[0]?.time, result.rows.at(-1)?.time]).toEqual(['2026-10-01', '2026-11-30']);
    expect([view.points[0]?.time, view.points.at(-1)?.time]).toEqual(['2026-10-05', '2026-11-23']);
    expect(view.notes).toEqual(['A week that is only partly inside these dates is left out.']);
    expect(describeResult(spec, result)).not.toContain('30 Nov');
  });

  it('adds the year to a date when there is more than one', () => {
    const winter = createDataset('2025-12-22', '2026-01-11');
    const spec: QuerySpec = { ...base, dimensions: [], grain: 'week', range: 'all' };
    expect(toSeries(spec, runQuery(winter, spec)).points.map((p) => p.label)).toEqual(['22 Dec 2025', '29 Dec 2025', '5 Jan 2026']);
  });

  it('draws the five largest of a long split', () => {
    const spec: QuerySpec = { ...base, dimensions: ['department'], grain: 'day' };
    const view = toSeries(spec, runQuery(data, spec));
    expect(view.series).toHaveLength(5);
    expect(view.series[0]?.name).toBe('Grocery');
    expect(view.notes).toEqual(['These are the largest 5 of 10 departments. The table has all of them.']);
  });

  it('draws only measures that share a unit', () => {
    const spec: QuerySpec = { ...base, measures: ['sales', 'margin', 'margin_rate'], dimensions: [], grain: 'day' };
    const view = toSeries(spec, runQuery(data, spec));
    expect(view.series.map((s) => s.name)).toEqual(['Net sales', 'Gross margin']);
  });

  it('colours a grid within each row', () => {
    const spec: QuerySpec = { ...base, dimensions: ['department', 'weekday'] };
    const grid = toGrid(spec, runQuery(data, spec));
    expect(grid.columns[0]).toEqual({ key: 'Monday', label: 'Monday' });
    expect(grid.rows).toHaveLength(10);
    for (const row of grid.rows) {
      expect(Math.max(...row.cells.map((c) => c.strength))).toBe(1);
      expect(Math.min(...row.cells.map((c) => c.strength))).toBe(0);
    }
  });
});

describe('words and numbers', () => {
  it.each([
    [1234.5, 'currency', false, '$1,235'],
    [12.345, 'currency', false, '$12.35'],
    [1452338766.83, 'currency', true, '$1.5B'],
    [999_960, 'number', true, '1M'],
    [0, 'currency', true, '$0'],
    [38.7, 'currency', true, '$38.70'],
    [-4200, 'currency', true, '-$4.2K'],
    [0.2689, 'percent', false, '26.9%'],
    [null, 'currency', false, 'No data'],
  ] as const)('formats %s as %s', (value, format, compact, expected) => {
    expect(formatValue(value, format, compact)).toBe(expected);
  });

  it('colours a change by its meaning', () => {
    const up = { goodWhen: 'up', format: 'number' } as const;
    expect(changeOf(110, 100, up)).toMatchObject({ text: 'Up 10.0%', tone: 'good' });
    expect(changeOf(110, 100, { ...up, goodWhen: 'down' })).toMatchObject({ text: 'Up 10.0%', tone: 'bad' });
    expect(changeOf(100, 100, up)).toMatchObject({ text: 'No change', tone: 'neutral' });
    expect(changeOf(5, 0, up)).toBeNull();
    expect(changeOf(0.23, 0.2, { ...up, format: 'percent' })?.text).toBe('Up 3.0 points');
  });

  it('writes one day as one date', () => {
    expect(describeRange({ from: '2026-11-27', to: '2026-11-27' })).toBe('27 Nov 2026');
    expect(describeRange({ from: '2026-11-27', to: '2026-11-30' })).toBe('27 Nov 2026 to 30 Nov 2026');
  });

  it('names periods', () => {
    expect([formatPeriod('2026-08-03', 'week'), formatPeriod('2026-08-01', 'month'), formatPeriod('2026-07-01', 'quarter')]).toEqual([
      '3 Aug',
      'Aug 2026',
      'Q3 2026',
    ]);
  });

  it('describes a chart for people who cannot see it', () => {
    const spec: QuerySpec = { ...base, dimensions: ['channel'], compare: 'previous_period' };
    expect(describeSpec(spec)).toBe('Net sales by channel');
    expect(describeResult(spec, runQuery(data, spec))).toMatch(
      /^Net sales: \$[\d.]+M, (up|down) [\d.]+% on the period before\. Highest: In store, \$[\d.]+M\. Lowest: Delivery, \$[\d.]+M\.$/,
    );
    expect(describeResult(spec, { ...runQuery(data, spec), rows: [] })).toBe('No sales match these filters.');
  });

  it('does not call the last of a top three the lowest of all', () => {
    const spec: QuerySpec = { ...base, dimensions: ['store'], limit: 3 };
    expect(describeResult(spec, runQuery(data, spec))).toMatch(/Highest of these: .+ Lowest of these: /);
  });

  it('shortens a filter that leaves out one value', () => {
    const except = canonicalSpec({
      ...base,
      filters: [
        {
          dimension: 'department',
          values: [
            'Grocery',
            'Fresh Produce',
            'Household',
            'Health & Beauty',
            'Pharmacy',
            'Electronics',
            'Apparel',
            'Home & Garden',
            'Sporting Goods',
          ],
        },
      ],
    });
    expect(describeFilter(except.filters[0] as (typeof except.filters)[number])).toBe('All departments except Toys');
  });
});

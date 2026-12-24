import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Dashboard, Session } from '@tallyboard/core';
import { createDataset } from '@tallyboard/core/engine';
import { createService, memoryStore } from '@tallyboard/core/service';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chatModel } from '../src/chat-model.ts';
import { createHttpServer, type HttpOptions } from '../src/http.ts';
import { sqliteStore } from '../src/sqlite-store.ts';

const folder = mkdtempSync(join(tmpdir(), 'tallyboard-'));
const dataset = createDataset('2026-11-01', '2026-11-30');
const servers: Server[] = [];

beforeAll(() => {
  writeFileSync(join(folder, 'index.html'), '<!doctype html><title>Tallyboard</title><div id="root"></div>');
  writeFileSync(join(folder, 'app.js'), `console.log('${'x'.repeat(4000)}')`);
});
afterAll(() => {
  for (const server of servers) server.close();
  rmSync(folder, { recursive: true, force: true });
});

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A tiny browser: keeps the cookie and the CSRF token. */
async function open(options: Partial<HttpOptions> = {}) {
  const service = createService({ dataset, dashboards: memoryStore() });
  const base = await listen(await createHttpServer({ service, webRoot: folder, ...options }));
  let cookie = '';
  let csrf = '';
  const send = async (path: string, init: RequestInit & { headers?: Record<string, string> } = {}) => {
    const response = await fetch(base + path, { ...init, headers: { ...(cookie && { cookie }), ...init.headers } });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0] as string;
    return response;
  };
  const session = (await (await send('/api/session')).json()) as Session;
  csrf = session.csrfToken;
  const write = (method: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
    send(path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, ...headers } });
  return {
    base,
    send,
    write,
    session,
    cookie: () => cookie,
    setToken: (token: string) => {
      csrf = token;
    },
  };
}

const query = (spec: object) => `/api/query?q=${encodeURIComponent(JSON.stringify(spec))}`;
const byRegion = query({ measures: ['sales'], dimensions: ['region'], range: 'all', filters: [] });

describe('sessions', () => {
  it('uses a cookie that scripts and other sites cannot use', async () => {
    const browser = await open();
    const response = await fetch(`${browser.base}/api/session`);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/HttpOnly; SameSite=Strict/);
    const secure = await open({ secure: true });
    const strict = (await fetch(`${secure.base}/api/session`)).headers.get('set-cookie') ?? '';
    expect(strict).toMatch(/^__Host-tallyboard=.*; Secure$/);
  });

  it('refuses data without a session', async () => {
    const { base } = await open();
    expect((await fetch(base + byRegion)).status).toBe(401);
  });

  it('starts a new session for a new account, and the old one stops working', async () => {
    const browser = await open();
    const old = browser.cookie();
    const switched = await browser.write('POST', '/api/session', { userId: 'luis' });
    const session = (await switched.json()) as Session;
    expect(session.user.name).toBe('Luis Ortega');
    expect(browser.cookie()).not.toBe(old);
    expect((await fetch(browser.base + byRegion, { headers: { cookie: old } })).status).toBe(401);
    const rows = ((await (await browser.send(byRegion)).json()) as { rows: { keys: string[] }[] }).rows;
    expect(rows.map((r) => r.keys[0])).toEqual(['West']);
  });
});

describe('protection against other sites', () => {
  const body = { name: 'New', description: '', range: 'last_7_days', widgets: [] };

  it('accepts a change with the token', async () => {
    const { write } = await open();
    expect((await write('POST', '/api/dashboards', body)).status).toBe(201);
  });

  it.each([
    ['no token', { 'x-csrf-token': '' }, 403],
    ['a wrong token', { 'x-csrf-token': 'x'.repeat(43) }, 403],
    ['another origin', { origin: 'https://evil.example' }, 403],
    ['a form content type', { 'content-type': 'text/plain' }, 415],
  ])('rejects a change with %s', async (_, headers, status) => {
    const { write } = await open();
    expect((await write('POST', '/api/dashboards', body, headers)).status).toBe(status);
  });

  it('sends a strict policy with every page', async () => {
    const { send } = await open();
    const page = await send('/');
    const policy = page.headers.get('content-security-policy') ?? '';
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("require-trusted-types-for 'script'");
    expect(policy).not.toContain('unsafe-inline');
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('requests', () => {
  it('answers a repeated query with "not modified"', async () => {
    const { send } = await open();
    const first = await send(byRegion);
    const etag = first.headers.get('etag') as string;
    expect(first.headers.get('cache-control')).toBe('private, no-cache');
    const second = await send(byRegion, { headers: { 'if-none-match': etag } });
    expect(second.status).toBe(304);
    expect(await second.text()).toBe('');
  });

  it('refuses to overwrite a dashboard that changed in the meantime', async () => {
    const { send, write } = await open();
    const { id, updatedAt, version, ...input } = (await (await send('/api/dashboards/overview')).json()) as Dashboard;
    expect((await write('PUT', `/api/dashboards/${id}`, { ...input, name: 'First' }, { 'if-match': `"${version}"` })).status).toBe(200);
    const second = await write('PUT', `/api/dashboards/${id}`, { ...input, name: 'Second' }, { 'if-match': `"${version}"` });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(updatedAt).toMatch(/^\d{4}-/);
  });

  it('returns script tags in a name as plain data', async () => {
    const { send, write } = await open();
    const name = '<img src=x onerror=alert(1)>';
    const created = (await (
      await write('POST', '/api/dashboards', { name, description: '', range: 'all', widgets: [] })
    ).json()) as Dashboard;
    const response = await send(`/api/dashboards/${created.id}`);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(((await response.json()) as Dashboard).name).toBe(name);
  });

  it('rejects large bodies and broken JSON', async () => {
    const { write, send, session } = await open();
    expect((await write('POST', '/api/ask', { question: 'x'.repeat(70_000) })).status).toBe(413);
    const broken = await send('/api/ask', {
      method: 'POST',
      body: '{',
      headers: { 'content-type': 'application/json', 'x-csrf-token': session.csrfToken },
    });
    expect(broken.status).toBe(400);
  });

  it('slows down a client that asks too much', async () => {
    const { write } = await open({ questionsPerMinute: 3 });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await write('POST', '/api/ask', { question: 'sales' })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});

describe('the web app', () => {
  it('compresses files and sends the page for every route', async () => {
    const { base } = await open();
    const script = await fetch(`${base}/app.js`, { headers: { 'accept-encoding': 'br' } });
    expect(script.headers.get('content-encoding')).toBe('br');
    expect(Number(script.headers.get('content-length'))).toBeLessThan(200);
    expect(await (await fetch(`${base}/dashboards/overview`)).text()).toContain('<div id="root">');
    expect((await fetch(`${base}/missing.js`)).status).toBe(404);
  });

  it('never serves a file from outside its folder', async () => {
    const { base } = await open();
    for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%5cpackage.json', '/assets/../../package.json']) {
      expect((await fetch(base + path)).status, path).toBe(404);
    }
  });
});

describe('storage', () => {
  it('keeps dashboards after a restart', () => {
    const file = join(folder, 'test.db');
    const dashboard: Dashboard = {
      id: 'a',
      name: "O'Brien",
      description: '',
      range: 'all',
      widgets: [],
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    };
    const first = sqliteStore(file);
    first.put('maya', dashboard);
    first.put('maya', { ...dashboard, version: 2 });
    first.close();
    const second = sqliteStore(file);
    expect(second.list('maya')).toEqual([{ ...dashboard, version: 2 }]);
    expect(second.list('luis')).toEqual([]);
    second.delete('maya', 'a');
    expect(second.list('maya')).toEqual([]);
    second.close();
  });
});

describe('the language model client', () => {
  it('sends the schema and returns the reply', async () => {
    let received: { authorization: string | undefined; body: Record<string, unknown> } | undefined;
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      received = {
        authorization: request.headers.authorization,
        body: JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>,
      };
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ choices: [{ message: { content: '{"answerable":false}' } }] }));
    });
    const base = await listen(server);
    const complete = chatModel({ baseUrl: `${base}/v1/`, model: 'test', apiKey: 'secret' });
    const reply = await complete({ system: 's', question: 'q', schema: { type: 'object' } }, AbortSignal.timeout(5000));
    expect(reply).toBe('{"answerable":false}');
    expect(received?.authorization).toBe('Bearer secret');
    expect(received?.body).toMatchObject({
      model: 'test',
      temperature: 0,
      response_format: { type: 'json_schema', json_schema: { schema: { type: 'object' } } },
    });
  });
});

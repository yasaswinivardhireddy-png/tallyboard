import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, get, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Dashboard, Session, User } from '@tallyboard/core';
import { createDataset } from '@tallyboard/core/engine';
import { createService, memoryStore, USERS } from '@tallyboard/core/service';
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
    const response = await fetch(base + path, { ...init, headers: { ...(cookie && { cookie }), 'x-csrf-token': csrf, ...init.headers } });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0] as string;
    return response;
  };
  const session = (await (await send('/api/session')).json()) as Session;
  csrf = session.csrfToken;
  const write = (method: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
    send(path, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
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
    expect(cookie).toMatch(/HttpOnly; SameSite=Lax/);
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
    const old = { cookie: browser.cookie(), 'x-csrf-token': browser.session.csrfToken };
    const switched = await browser.write('POST', '/api/session', { userId: 'luis' });
    const session = (await switched.json()) as Session;
    expect(session.user.name).toBe('Luis Ortega');
    expect(browser.cookie()).not.toBe(old.cookie);
    expect((await fetch(browser.base + byRegion, { headers: old })).status).toBe(401);
    // Another tab shares the new cookie but still has the token of the old account. It gets no data under the wrong name.
    expect((await browser.send(byRegion)).status).toBe(403);
    browser.setToken(session.csrfToken);
    const rows = ((await (await browser.send(byRegion)).json()) as { rows: { keys: string[] }[] }).rows;
    expect(rows.map((r) => r.keys[0])).toEqual(['West']);
  });
});

describe('new sessions', () => {
  it('are limited per address, whatever the visitor writes into the header', async () => {
    const { base } = await open({ sessionsPerMinute: 3, isBehindProxy: true });
    const visit = async (forwarded: string) => (await fetch(`${base}/`, { headers: { 'x-forwarded-for': forwarded } })).status;
    const statuses = [];
    for (let i = 1; i <= 4; i++) statuses.push(await visit(`192.0.2.${i}, 198.51.100.7`));
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect(await visit('198.51.100.8')).toBe(200);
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
    ['the origin of a sandboxed page', { origin: 'null' }, 403],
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

  it('slows down a visitor who asks too much, also after starting over', async () => {
    const { send, setToken, write } = await open({ questionsPerMinute: 3 });
    const ask = async () => (await write('POST', '/api/ask', { question: 'sales' })).status;
    expect([await ask(), await ask(), await ask(), await ask()]).toEqual([200, 200, 200, 429]);
    const fresh = (await (await send('/api/session', { headers: { cookie: '' } })).json()) as Session;
    setToken(fresh.csrfToken);
    expect(await ask()).toBe(429);
  });

  it('answers an address that is not valid with an error of the visitor, not of the server', async () => {
    const { base } = await open();
    const { hostname, port } = new URL(base);
    const status = await new Promise((resolve) => get({ hostname, port, path: '//' }, (response) => resolve(response.resume().statusCode)));
    expect(status).toBe(400);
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

  it('gives a new person sample dashboards, and never brings back the ones they deleted', async () => {
    const maya = USERS[0] as User;
    const start = async () => {
      const dashboards = sqliteStore(join(folder, 'samples.db'));
      const service = createService({ dataset, dashboards });
      const { body } = await service(maya, { method: 'GET', path: '/api/dashboards', search: '' });
      return { dashboards, service, found: body as Dashboard[] };
    };
    const first = await start();
    expect(first.found).toHaveLength(3);
    for (const { id } of first.found) await first.service(maya, { method: 'DELETE', path: `/api/dashboards/${id}`, search: '' });
    first.dashboards.close();
    const second = await start();
    expect(second.found).toEqual([]);
    second.dashboards.close();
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
    const examples = [{ question: 'before', reply: '{}' }];
    const reply = await complete({ system: 's', examples, question: 'q', schema: { type: 'object' } }, AbortSignal.timeout(5000));
    expect(reply).toBe('{"answerable":false}');
    expect(received?.authorization).toBe('Bearer secret');
    expect(received?.body).toMatchObject({
      model: 'test',
      temperature: 0,
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'before' },
        { role: 'assistant', content: '{}' },
        { role: 'user', content: 'q' },
      ],
      response_format: { type: 'json_schema', json_schema: { schema: { type: 'object' } } },
    });
  });
});

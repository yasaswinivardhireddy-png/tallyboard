import type { Answer } from './ask/interpret.ts';
import type { QueryResult } from './engine/query.ts';
import type { RowsPage, RowsRequest } from './engine/rows.ts';
import type { DataInfo, Session, Vital, VitalSummary } from './service/types.ts';
import type { Dashboard, DashboardInput, DashboardSummary, QuerySpec } from './spec.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export type TransportInit = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  keepalive?: boolean;
};
/** Sends one request. The apps use `fetch`; the live demo posts to a Web Worker instead. */
export type Transport = (path: string, init: TransportInit) => Promise<Response>;

type CallOptions = { body?: unknown; ifMatch?: number; signal?: AbortSignal | undefined; keepalive?: boolean };

const SESSION = '/api/session';

const inputOf = ({ name, description, range, compare, widgets }: DashboardInput): DashboardInput => ({
  name,
  description,
  range,
  ...(compare && { compare }),
  widgets,
});

const asParam = (value: unknown) => encodeURIComponent(JSON.stringify(value));

export function createApi(send: Transport) {
  // Kept in memory and never in web storage, which every script on the page could read later.
  let csrfToken = '';
  let person: string | undefined;
  const saved = new Map<string, Dashboard>();
  const listeners = new Set<(session: Session) => void>();

  const adoptSession = (session: Session) => {
    csrfToken = session.csrfToken;
    if (session.user.id !== person) saved.clear();
    person = session.user.id;
    for (const listener of listeners) listener(session);
    return session;
  };

  let renewal: Promise<Session> | undefined;
  /** Several requests can find out at the same moment that the session has ended. They share one new session. */
  const renewSession = () => {
    renewal ??= call<Session>('GET', SESSION)
      .then(adoptSession)
      .finally(() => {
        renewal = undefined;
      });
    return renewal;
  };

  async function call<T>(method: string, path: string, options: CallOptions = {}, isSecondTry = false): Promise<T> {
    // Reads carry the token as well. A tab that was left open while another tab changed the account is found out by it.
    const headers: Record<string, string> = { accept: 'application/json', 'x-csrf-token': csrfToken };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.ifMatch !== undefined) headers['if-match'] = `"${options.ifMatch}"`;
    let response: Response;
    try {
      response = await send(path, {
        method,
        headers,
        ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
        ...(options.signal && { signal: options.signal }),
        ...(options.keepalive && { keepalive: true }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new ApiError(0, 'offline', 'The server could not be reached. Check your connection and try again.');
    }
    if (response.status === 204) return undefined as T;
    const body = (await response.json().catch(() => null)) as (T & { error?: { code: string; message: string } }) | null;

    const isSessionOver = response.status === 401 || body?.error?.code === 'csrf';
    if (isSessionOver && !isSecondTry && !(method === 'GET' && path === SESSION)) {
      const before = person;
      const { user } = await renewSession();
      // Repeating the request now would read or change the data of someone else.
      if (before !== undefined && before !== user.id && path !== SESSION) {
        throw new ApiError(409, 'account_changed', `This browser now uses the account of ${user.name}.`);
      }
      return call(method, path, options, true);
    }
    if (!response.ok || body === null) {
      throw new ApiError(
        response.status,
        body?.error?.code ?? 'unknown',
        body?.error?.message ?? 'Something went wrong. Please try again.',
      );
    }
    return body;
  }

  const remember = (dashboard: Dashboard) => {
    saved.set(dashboard.id, dashboard);
    return dashboard;
  };
  const load = (id: string, signal?: AbortSignal) => call<Dashboard>('GET', `/api/dashboards/${id}`, { signal }).then(remember);
  const save = (dashboard: Dashboard) =>
    call<Dashboard>('PUT', `/api/dashboards/${dashboard.id}`, { body: inputOf(dashboard), ifMatch: dashboard.version }).then(remember);

  return {
    /** Takes over a session that the page already contains. */
    adoptSession,
    /** Tells about every new session, also when another tab has changed the account. */
    onSession(listener: (session: Session) => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    session: renewSession,
    switchUser: (userId: string) => call<Session>('POST', SESSION, { body: { userId } }).then(adoptSession),
    info: (signal?: AbortSignal) => call<DataInfo>('GET', '/api/info', { signal }),
    query: (spec: QuerySpec, signal?: AbortSignal) => call<QueryResult>('GET', `/api/query?q=${asParam(spec)}`, { signal }),
    rows: (request: RowsRequest, signal?: AbortSignal) => call<RowsPage>('GET', `/api/rows?q=${asParam(request)}`, { signal }),
    dashboards: (signal?: AbortSignal) => call<DashboardSummary[]>('GET', '/api/dashboards', { signal }),
    dashboard: load,
    /** The version that the server had last, without changes that are still being saved. */
    savedDashboard: (id: string) => saved.get(id),
    createDashboard: (input: DashboardInput) => call<Dashboard>('POST', '/api/dashboards', { body: inputOf(input) }).then(remember),
    /**
     * Applies a change to the newest version and saves it. A change is a function, so after a conflict it is applied
     * again to what was saved in the meantime, and both edits survive.
     */
    changeDashboard: async (id: string, change: (dashboard: Dashboard) => Dashboard) => {
      try {
        return await save(change(saved.get(id) ?? (await load(id))));
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'conflict') throw error;
        return save(change(await load(id)));
      }
    },
    deleteDashboard: (id: string) => call<void>('DELETE', `/api/dashboards/${id}`).then(() => void saved.delete(id)),
    ask: (question: string) => call<Answer>('POST', '/api/ask', { body: { question } }),
    vitals: (signal?: AbortSignal) => call<VitalSummary[]>('GET', '/api/vitals', { signal }),
    /** `keepalive` lets the request finish after the page has closed. */
    reportVitals: (vitals: Vital[]) => call<void>('POST', '/api/vitals', { body: vitals, keepalive: true }),
  };
}
export type Api = ReturnType<typeof createApi>;

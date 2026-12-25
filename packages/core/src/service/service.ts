import * as z from 'zod/mini';
import { interpret } from '../ask/interpret.ts';
import { askLanguageModel, type Complete } from '../ask/language-model.ts';
import { canonicalFilters, canonicalSpec } from '../canonical.ts';
import { fromDay } from '../dates.ts';
import type { Dataset } from '../engine/dataset.ts';
import { QueryTooLargeError, runQuery } from '../engine/query.ts';
import { listRows } from '../engine/rows.ts';
import { BASE_MEASURES } from '../model.ts';
import { type Dashboard, dashboardInputSchema, dateRangeSchema, type Filter, filterSchema, querySpecSchema } from '../spec.ts';
import { SEED_DASHBOARDS } from './seeds.ts';
import {
  type DashboardStore,
  type DataInfo,
  type ServiceRequest,
  type ServiceResponse,
  type User,
  VITALS,
  type Vital,
  type VitalName,
  type VitalSummary,
} from './types.ts';

export const USERS: readonly User[] = [
  { id: 'maya', name: 'Maya Chen', role: 'Merchandising analyst', scope: [] },
  { id: 'luis', name: 'Luis Ortega', role: 'West region manager', scope: [{ dimension: 'region', values: ['West'] }] },
];

const rowsRequestSchema = z.strictObject({
  range: dateRangeSchema,
  filters: z.array(filterSchema).check(z.maxLength(7)),
  sort: z.strictObject({ by: z.enum(['date', ...BASE_MEASURES]), direction: z.enum(['asc', 'desc']) }),
  limit: z.int().check(z.gte(1), z.lte(500)),
  cursor: z.optional(z.string().check(z.regex(/^[0-9a-z]{1,8}$/))),
});
const askSchema = z.strictObject({ question: z.string().check(z.trim(), z.minLength(1), z.maxLength(300)) });
const vitalsSchema = z
  .array(
    z.strictObject({
      name: z.enum(VITALS),
      value: z.number().check(z.gte(0), z.lte(600_000)),
      page: z.string().check(z.maxLength(60)),
    }),
  )
  .check(z.maxLength(20));

/** Good and poor limits from web.dev. A measure is good when 75% of visits are at or under the first number. */
const LIMITS: Record<Exclude<VitalName, 'ERROR'>, readonly [good: number, poor: number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
};

export class ServiceError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Keeps dashboards in memory. The browser demo and the tests use it. */
export function memoryStore(): DashboardStore {
  const owners = new Map<string, Map<string, Dashboard>>();
  const known = new Set<string>();
  const of = (owner: string) => {
    const theirs = owners.get(owner) ?? new Map<string, Dashboard>();
    owners.set(owner, theirs);
    return theirs;
  };
  return {
    list: (owner) => [...of(owner).values()],
    put: (owner, dashboard) => void of(owner).set(dashboard.id, structuredClone(dashboard)),
    delete: (owner, id) => void of(owner).delete(id),
    isNewOwner: (owner) => !known.has(owner) && Boolean(known.add(owner)),
  };
}

export type ServiceOptions = {
  dataset: Dataset;
  dashboards: DashboardStore;
  /** Calls a language model. Without it, questions are read by rules alone. */
  complete?: Complete | undefined;
  now?: () => Date;
  newId?: () => string;
};

function parse<T extends z.core.$ZodType>(schema: T, value: unknown): z.output<T> {
  const result = z.safeParse(schema, value);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new ServiceError(400, 'invalid_request', `${issue?.path.join('.') || 'Request'}: ${issue?.message ?? 'is not valid'}`);
}

function parseJson(text: string | null): unknown {
  try {
    return JSON.parse(text ?? '');
  } catch {
    throw new ServiceError(400, 'invalid_json', 'The request is not valid JSON.');
  }
}

/** A short, stable fingerprint (FNV-1a) for ETags. */
export function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

function summarizeVitals(vitals: readonly Vital[]): VitalSummary[] {
  return VITALS.flatMap((name): VitalSummary[] => {
    const values = vitals.filter((v) => v.name === name).map((v) => v.value);
    if (name === 'ERROR') return [{ name, p75: values.length, samples: values.length, rating: values.length === 0 ? 'good' : 'poor' }];
    if (values.length === 0) return [];
    values.sort((a, b) => a - b);
    const p75 = values[Math.ceil(values.length * 0.75) - 1] as number;
    const [good, poor] = LIMITS[name];
    return [{ name, p75, samples: values.length, rating: p75 <= good ? 'good' : p75 <= poor ? 'needs improvement' : 'poor' }];
  });
}

/**
 * The whole API as one function from request to response. The Node server puts HTTP in front of it, and the
 * live demo runs the same function in a Web Worker, so both behave the same.
 */
export function createService(options: ServiceOptions) {
  const { dataset, dashboards, complete } = options;
  const now = options.now ?? (() => new Date());
  const newId = options.newId ?? (() => crypto.randomUUID());
  const vitals: Vital[] = [];
  const version = `${dataset.rows}-${dataset.lastDay}`;

  const limitTo = (user: User, filters: readonly Filter[]) => canonicalFilters([...user.scope, ...filters]);

  function dashboardsOf(user: User): Dashboard[] {
    if (dashboards.isNewOwner(user.id)) {
      for (const seed of SEED_DASHBOARDS) dashboards.put(user.id, { ...seed, version: 1, updatedAt: now().toISOString() });
    }
    return dashboards.list(user.id);
  }

  function dashboardOf(user: User, id: string): Dashboard {
    const found = dashboardsOf(user).find((d) => d.id === id);
    if (!found) throw new ServiceError(404, 'not_found', 'This dashboard does not exist.');
    return found;
  }

  /** The data only changes when the server restarts, so an unchanged question needs no work at all. */
  function cached(user: User, request: ServiceRequest, question: unknown, answer: () => unknown): ServiceResponse {
    const etag = `"${fingerprint(`${version}|${user.id}|${JSON.stringify(question)}`)}"`;
    if (request.ifNoneMatch === etag) return { status: 304, body: null, etag };
    return { status: 200, body: answer(), etag };
  }

  async function ask(question: string): Promise<ServiceResponse> {
    if (!complete) return { status: 200, body: interpret(question, dataset.lastDay) };
    try {
      return { status: 200, body: await askLanguageModel(question, dataset.lastDay, complete, AbortSignal.timeout(20_000)) };
    } catch {
      const answer = interpret(question, dataset.lastDay);
      return {
        status: 200,
        body: { ...answer, notes: ['The language model gave no usable answer, so rules were used.', ...answer.notes] },
      };
    }
  }

  async function route(user: User, request: ServiceRequest): Promise<ServiceResponse> {
    const search = new URLSearchParams(request.search);
    const [resource, id = '', ...rest] = request.path.replace(/^\/api\//, '').split('/');
    if (rest.length > 0) throw new ServiceError(404, 'not_found', 'There is nothing at this address.');

    switch (`${request.method} ${resource}${id && '/:id'}`) {
      case 'GET info': {
        const info: DataInfo = {
          firstDate: fromDay(dataset.firstDay),
          lastDate: fromDay(dataset.lastDay),
          rows: dataset.rows,
          askSource: complete ? 'model' : 'rules',
        };
        return { status: 200, body: info };
      }
      case 'GET query': {
        const spec = canonicalSpec(parse(querySpecSchema, parseJson(search.get('q'))));
        return cached(user, request, spec, () => runQuery(dataset, { ...spec, filters: limitTo(user, spec.filters) }));
      }
      case 'GET rows': {
        const wanted = parse(rowsRequestSchema, parseJson(search.get('q')));
        return cached(user, request, wanted, () => listRows(dataset, { ...wanted, filters: limitTo(user, wanted.filters) }));
      }
      case 'GET dashboards': {
        const summaries = dashboardsOf(user).map((d) => ({
          id: d.id,
          name: d.name,
          description: d.description,
          widgets: d.widgets.length,
          updatedAt: d.updatedAt,
        }));
        return { status: 200, body: summaries };
      }
      case 'POST dashboards': {
        const input = parse(dashboardInputSchema, request.body);
        if (dashboardsOf(user).length >= 50) throw new ServiceError(409, 'too_many', 'You can keep up to 50 dashboards. Delete one first.');
        const created: Dashboard = { ...input, id: newId(), version: 1, updatedAt: now().toISOString() };
        dashboards.put(user.id, created);
        return { status: 201, body: created };
      }
      case 'GET dashboards/:id':
        return { status: 200, body: dashboardOf(user, id) };
      case 'PUT dashboards/:id': {
        const existing = dashboardOf(user, id);
        const input = parse(dashboardInputSchema, request.body);
        // Two tabs can edit the same dashboard. The second save must not silently undo the first.
        if (request.ifMatch !== `"${existing.version}"`)
          throw new ServiceError(409, 'conflict', 'This dashboard was changed somewhere else.');
        const saved: Dashboard = { ...input, id: existing.id, version: existing.version + 1, updatedAt: now().toISOString() };
        dashboards.put(user.id, saved);
        return { status: 200, body: saved };
      }
      case 'DELETE dashboards/:id':
        dashboards.delete(user.id, dashboardOf(user, id).id);
        return { status: 204, body: null };
      case 'POST ask':
        return ask(parse(askSchema, request.body).question);
      case 'GET vitals':
        return { status: 200, body: summarizeVitals(vitals) };
      case 'POST vitals':
        vitals.push(...parse(vitalsSchema, request.body));
        if (vitals.length > 5000) vitals.splice(0, vitals.length - 5000);
        return { status: 204, body: null };
      default:
        throw new ServiceError(404, 'not_found', 'There is nothing at this address.');
    }
  }

  return async function handle(user: User, request: ServiceRequest): Promise<ServiceResponse> {
    try {
      return await route(user, request);
    } catch (error) {
      if (error instanceof QueryTooLargeError) return { status: 400, body: { error: { code: 'too_large', message: error.message } } };
      if (error instanceof ServiceError) return { status: error.status, body: { error: { code: error.code, message: error.message } } };
      console.error(error);
      return { status: 500, body: { error: { code: 'internal', message: 'Something went wrong. Please try again.' } } };
    }
  };
}
export type Service = ReturnType<typeof createService>;

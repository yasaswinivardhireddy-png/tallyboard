import {
  infiniteQueryOptions,
  keepPreviousData,
  QueryClient,
  type QueryClientConfig,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { type Api, ApiError } from '../api.ts';
import { canonicalFilters, canonicalSpec } from '../canonical.ts';
import type { RowsRequest } from '../engine/rows.ts';
import type { Session } from '../service/types.ts';
import type { Dashboard, DashboardInput, DashboardSummary, QuerySpec } from '../spec.ts';

/** Server state for the web and mobile apps. Both use exactly these hooks. */

const MINUTE = 60_000;

export type RowsView = Omit<RowsRequest, 'cursor'>;

const keys = {
  session: ['session'] as const,
  /** Whose data is in the cache. On a phone the cache outlives the app, so this has to be stored with it. */
  person: ['person'] as const,
  info: ['info'] as const,
  query: (spec: QuerySpec) => ['query', canonicalSpec(spec)] as const,
  rows: (view: RowsView) => ['rows', { ...view, filters: canonicalFilters(view.filters) }] as const,
  dashboards: ['dashboards'] as const,
  dashboard: (id: string) => ['dashboard', id] as const,
  vitals: ['vitals'] as const,
};

/** A mistake in the request fails at once. A network or server problem gets two more tries. */
const shouldRetry = (failures: number, error: Error) =>
  failures < 2 && (!(error instanceof ApiError) || error.status === 0 || error.status >= 500);

export function createQueryClient(overrides: NonNullable<QueryClientConfig['defaultOptions']>['queries'] = {}): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 5 * MINUTE, gcTime: 30 * MINUTE, retry: shouldRetry, refetchOnWindowFocus: false, ...overrides },
    },
  });
  client.setQueryDefaults(keys.person, { gcTime: Number.POSITIVE_INFINITY, staleTime: Number.POSITIVE_INFINITY });
  return client;
}

/**
 * Puts a session on screen. When it belongs to someone else, everything that the last person could see is thrown away.
 * Returns whether that was the case.
 */
export function applySession(client: QueryClient, session: Session): boolean {
  const before = client.getQueryData<string>(keys.person);
  client.setQueryData(keys.session, session);
  client.setQueryData(keys.person, session.user.id);
  if (before === undefined || before === session.user.id) return false;
  const isTheirs = { predicate: ({ queryKey: [name] }: { queryKey: readonly unknown[] }) => name !== 'session' && name !== 'person' };
  // Resetting first also empties queries that a component still holds on to as its last known data.
  for (const query of client.getQueryCache().findAll({ ...isTheirs, type: 'inactive' })) query.reset();
  client.removeQueries({ ...isTheirs, type: 'inactive' });
  void client.resetQueries(isTheirs);
  return true;
}

export function createQueries(api: Api) {
  return {
    session: () => queryOptions({ queryKey: keys.session, queryFn: () => api.session(), staleTime: Number.POSITIVE_INFINITY }),
    info: () => queryOptions({ queryKey: keys.info, queryFn: ({ signal }) => api.info(signal), staleTime: Number.POSITIVE_INFINITY }),
    /** The result travels with its query. While a new one loads, the old result is still drawn by its own rules. */
    data: (wanted: QuerySpec) => {
      const spec = canonicalSpec(wanted);
      return queryOptions({ queryKey: keys.query(spec), queryFn: async ({ signal }) => ({ spec, result: await api.query(spec, signal) }) });
    },
    rows: (view: RowsView) =>
      infiniteQueryOptions({
        queryKey: keys.rows(view),
        queryFn: ({ pageParam, signal }) => api.rows({ ...view, ...(pageParam && { cursor: pageParam }) }, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (page) => page.nextCursor,
      }),
    dashboards: () => queryOptions({ queryKey: keys.dashboards, queryFn: ({ signal }) => api.dashboards(signal) }),
    dashboard: (id: string) => queryOptions({ queryKey: keys.dashboard(id), queryFn: ({ signal }) => api.dashboard(id, signal) }),
    vitals: () => queryOptions({ queryKey: keys.vitals, queryFn: ({ signal }) => api.vitals(signal), staleTime: 0 }),
  };
}
export type Queries = ReturnType<typeof createQueries>;

const ApiContext = createContext<{ api: Api; queries: Queries } | null>(null);

type ProviderProps = {
  api: Api;
  children: ReactNode;
  /** Must be the same function on every render. */
  onPersonChange?: () => void;
};

export function ApiProvider({ api, children, onPersonChange }: ProviderProps) {
  const client = useQueryClient();
  // Also hears about a change that was made in another tab, or by a server that started again.
  useEffect(
    () =>
      api.onSession((session) => {
        if (applySession(client, session)) onPersonChange?.();
      }),
    [api, client, onPersonChange],
  );
  const value = useMemo(() => ({ api, queries: createQueries(api) }), [api]);
  return <ApiContext value={value}>{children}</ApiContext>;
}

export function useApi() {
  const value = useContext(ApiContext);
  if (!value) throw new Error('useApi needs an ApiProvider above it.');
  return value;
}

/** Who is using the app, and which other demo accounts there are. */
export const useSession = () => useQuery(useApi().queries.session());

/** Changes when one person replaces another, but not when the first session arrives. As a key, it gives them a fresh page. */
export function usePersonKey(): number {
  const id = useSession().data?.user.id;
  const [person, setPerson] = useState({ id, key: 0 });
  if (id !== undefined && id !== person.id) setPerson({ id, key: person.id === undefined ? person.key : person.key + 1 });
  return person.key;
}

export const useInfo = () => useQuery(useApi().queries.info());
export const useDashboards = () => useQuery(useApi().queries.dashboards());
export const useDashboard = (id: string) => useQuery(useApi().queries.dashboard(id));
export const useVitals = () => useQuery(useApi().queries.vitals());

/** Keeps the old result on screen while a new one loads, so a chart changes in place and doesn't flash. */
export const useData = (spec: QuerySpec) => useQuery({ ...useApi().queries.data(spec), placeholderData: keepPreviousData });
export const useRows = (view: RowsView) => useInfiniteQuery({ ...useApi().queries.rows(view), placeholderData: keepPreviousData });

export function useSwitchUser() {
  const { api } = useApi();
  return useMutation({ mutationFn: (userId: string) => api.switchUser(userId) });
}

type Change = (dashboard: Dashboard) => Dashboard;

/**
 * Shows a change at once, saves it in the background and takes it back if saving fails. The screen always shows the
 * last saved version with the waiting changes on top, so one failed change doesn't take the others with it.
 *
 * `onError` belongs here and not in `mutate`, where it is not called after the person has left the page.
 */
export function useChangeDashboard(id: string, onError?: (error: Error) => void) {
  const { api } = useApi();
  const client = useQueryClient();
  const mutationKey = ['change-dashboard', id];
  const showWaiting = (except?: Change) => {
    const saved = api.savedDashboard(id);
    if (!saved) return;
    const waiting = client.getMutationCache().findAll({ mutationKey, status: 'pending' });
    const changes = waiting.map((mutation) => mutation.state.variables as Change).filter((change) => change !== except);
    client.setQueryData(
      keys.dashboard(id),
      changes.reduce((dashboard, change) => change(dashboard), saved),
    );
  };
  return useMutation({
    mutationKey,
    // Changes to one dashboard are saved one after the other, so each builds on the version before it.
    scope: { id: `dashboard-${id}` },
    mutationFn: (change: Change) => api.changeDashboard(id, change),
    onMutate: async () => {
      await client.cancelQueries({ queryKey: keys.dashboard(id) });
      showWaiting();
    },
    onError: (error) => onError?.(error),
    onSettled: (_saved, _error, change) => {
      showWaiting(change);
      return client.invalidateQueries({ queryKey: keys.dashboards });
    },
  });
}

export function useCreateDashboard() {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DashboardInput) => api.createDashboard(input),
    onSuccess: (created) => {
      client.setQueryData(keys.dashboard(created.id), created);
      return client.invalidateQueries({ queryKey: keys.dashboards });
    },
  });
}

export function useDeleteDashboard(onError?: (error: Error) => void) {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteDashboard(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey: keys.dashboards });
      const before = client.getQueryData<DashboardSummary[]>(keys.dashboards);
      client.setQueryData<DashboardSummary[]>(keys.dashboards, (list) => list?.filter((d) => d.id !== id));
      return { before };
    },
    onError: (error, _id, context) => {
      client.setQueryData(keys.dashboards, context?.before);
      onError?.(error);
    },
    onSuccess: (_result, id) => client.removeQueries({ queryKey: keys.dashboard(id) }),
    onSettled: () => client.invalidateQueries({ queryKey: keys.dashboards }),
  });
}

export function useAsk() {
  const { api } = useApi();
  return useMutation({ mutationFn: (question: string) => api.ask(question) });
}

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
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { type Api, ApiError } from '../api.ts';
import { canonicalFilters, canonicalSpec } from '../canonical.ts';
import type { RowsRequest } from '../engine/rows.ts';
import type { Dashboard, DashboardInput, DashboardSummary, QuerySpec } from '../spec.ts';

/** Server state for the web and mobile apps. Both use exactly these hooks. */

const MINUTE = 60_000;

export type RowsView = Omit<RowsRequest, 'cursor'>;

const keys = {
  session: ['session'] as const,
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
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 5 * MINUTE, gcTime: 30 * MINUTE, retry: shouldRetry, refetchOnWindowFocus: false, ...overrides },
    },
  });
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

export function ApiProvider({ api, children }: { api: Api; children: ReactNode }) {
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
export const useInfo = () => useQuery(useApi().queries.info());
export const useDashboards = () => useQuery(useApi().queries.dashboards());
export const useDashboard = (id: string) => useQuery(useApi().queries.dashboard(id));
export const useVitals = () => useQuery(useApi().queries.vitals());

/** Keeps the old result on screen while a new one loads, so a chart changes in place and doesn't flash. */
export const useData = (spec: QuerySpec) => useQuery({ ...useApi().queries.data(spec), placeholderData: keepPreviousData });
export const useRows = (view: RowsView) => useInfiniteQuery({ ...useApi().queries.rows(view), placeholderData: keepPreviousData });

export function useSwitchUser() {
  const { api } = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.switchUser(userId),
    onSuccess: async (session) => {
      // Nothing that the last person could see may stay on screen or in the cache.
      await client.cancelQueries();
      client.setQueryData(keys.session, session);
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' && query.getObserversCount() === 0 });
      await client.resetQueries({ predicate: (query) => query.queryKey[0] !== 'session' });
    },
  });
}

/** Shows a change at once, saves it in the background and puts the old version back if saving fails. */
export function useChangeDashboard(id: string) {
  const { api } = useApi();
  const client = useQueryClient();
  const mutationKey = ['change-dashboard', id];
  return useMutation({
    mutationKey,
    // Changes to one dashboard are saved one after the other, so each builds on the version before it.
    scope: { id: `dashboard-${id}` },
    mutationFn: (change: (dashboard: Dashboard) => Dashboard) => api.changeDashboard(id, change),
    onMutate: async (change) => {
      await client.cancelQueries({ queryKey: keys.dashboard(id) });
      const before = client.getQueryData<Dashboard>(keys.dashboard(id));
      if (before) client.setQueryData(keys.dashboard(id), change(before));
      return { before };
    },
    onError: (_error, _change, context) => {
      if (context?.before) client.setQueryData(keys.dashboard(id), context.before);
    },
    onSettled: async (saved) => {
      // While another change is waiting, the screen is already ahead of what was just saved.
      if (client.isMutating({ mutationKey }) > 1) return;
      if (saved) client.setQueryData(keys.dashboard(id), saved);
      else await client.invalidateQueries({ queryKey: keys.dashboard(id) });
      await client.invalidateQueries({ queryKey: keys.dashboards });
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

export function useDeleteDashboard() {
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
    onError: (_error, _id, context) => {
      client.setQueryData(keys.dashboards, context?.before);
    },
    onSuccess: (_result, id) => client.removeQueries({ queryKey: keys.dashboard(id) }),
    onSettled: () => client.invalidateQueries({ queryKey: keys.dashboards }),
  });
}

export function useAsk() {
  const { api } = useApi();
  return useMutation({ mutationFn: (question: string) => api.ask(question) });
}

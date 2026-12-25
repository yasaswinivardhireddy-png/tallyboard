import type { DashboardSummary } from '@tallyboard/core';
import { useApi, useCreateDashboard, useDashboards } from '@tallyboard/core/react';
import { useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ErrorMessage } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePageTitle } from '@/hooks/use-page-title';
import { preloadPage } from '@/pages';

const loadDialog = () => import('@/components/form-dialog');
// Only gets a head start. If it fails, the click tries again and reports the problem.
const preloadDialog = () => void loadDialog().catch(() => {});
const FormDialog = lazy(async () => ({ default: (await loadDialog()).FormDialog }));

function DashboardLink({ dashboard }: { dashboard: DashboardSummary }) {
  const client = useQueryClient();
  const { queries } = useApi();
  const prefetch = () => {
    preloadPage('/dashboards');
    void client.prefetchQuery(queries.dashboard(dashboard.id));
  };
  return (
    <Link
      to={`/dashboards/${dashboard.id}`}
      onPointerEnter={prefetch}
      onFocus={prefetch}
      className="flex h-full flex-col gap-1.5 rounded-xl border bg-card p-5 transition-colors hover:border-primary"
    >
      <span className="text-lg font-medium">{dashboard.name}</span>
      <span className="text-muted-foreground">{dashboard.description || 'No description'}</span>
      <span className="mt-auto pt-3 text-sm text-muted-foreground">
        {dashboard.widgets} {dashboard.widgets === 1 ? 'chart' : 'charts'}
      </span>
    </Link>
  );
}

export function DashboardsPage() {
  usePageTitle('Dashboards');
  const { data: dashboards, error, refetch } = useDashboards();
  const create = useCreateDashboard();
  const navigate = useNavigate();
  const [isCreating, setIsCreating] = useState(false);
  const openDialog = () => {
    create.reset();
    setIsCreating(true);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboards</h1>
        <Button size="lg" onClick={openDialog} onPointerEnter={preloadDialog} onFocus={preloadDialog}>
          <PlusIcon />
          New dashboard
        </Button>
      </div>
      <div className="mt-5">
        {error && !dashboards ? (
          <ErrorMessage error={error} onRetry={() => void refetch()} />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy={!dashboards}>
            {dashboards
              ? dashboards.map((dashboard) => (
                  <li key={dashboard.id}>
                    <DashboardLink dashboard={dashboard} />
                  </li>
                ))
              : ['a', 'b', 'c'].map((key) => (
                  <li key={key}>
                    <Skeleton className="h-34 rounded-xl" />
                  </li>
                ))}
          </ul>
        )}
        {dashboards?.length === 0 && (
          <p className="text-muted-foreground">You have no dashboards yet. Create one, or save a chart from Explore.</p>
        )}
      </div>
      {isCreating && (
        <Suspense>
          <FormDialog
            isOpen
            onOpenChange={setIsCreating}
            title="New dashboard"
            description="Give it a name now. You can add charts from Explore and Ask."
            submitLabel="Create dashboard"
            fields={[
              { name: 'name', label: 'Name', value: '', maxLength: 80 },
              { name: 'description', label: 'Description', value: '', isOptional: true, maxLength: 200 },
            ]}
            isPending={create.isPending}
            error={create.error}
            onSubmit={({ name = '', description = '' }) =>
              create.mutate(
                { name, description, range: 'last_90_days', widgets: [] },
                { onSuccess: ({ id }) => void navigate(`/dashboards/${id}`) },
              )
            }
          />
        </Suspense>
      )}
    </>
  );
}

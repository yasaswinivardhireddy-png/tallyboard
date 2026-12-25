import { type Dashboard, scopedQuery, type Widget } from '@tallyboard/core';
import { useChangeDashboard, useDashboard, useDeleteDashboard } from '@tallyboard/core/react';
import { cn } from 'cn';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { DataCard } from '@/components/charts/data-card';
import { ErrorMessage, Loading } from '@/components/feedback';
import { CompareSelect, RangeSelect } from '@/components/filters/date-range';
import { FilterBar } from '@/components/filters/filter-bar';
import { FormDialog } from '@/components/form-dialog';
import { useToast } from '@/components/toaster';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { type Change, insertWidget, moveWidget, removeWidget, rename, updateWidget } from '@/features/dashboards/changes';
import { menuId, WidgetMenu } from '@/features/dashboards/widget-menu';
import { usePageTitle } from '@/hooks/use-page-title';
import { useReturnFocus } from '@/hooks/use-return-focus';
import { type Scope, toggleValue, useScope } from '@/lib/url-state';

const SPAN: Record<Widget['size'], string> = { small: '', medium: 'sm:col-span-2', large: 'sm:col-span-2 lg:col-span-4' };

type WidgetCardProps = {
  widget: Widget;
  scope: Scope;
  position: number;
  count: number;
  onScope: (change: Partial<Scope>) => void;
  onChange: (change: Change, done?: string, undo?: Change) => void;
  onRename: (widget: Widget) => void;
};

const WidgetCard = memo(function WidgetCard({ widget, scope, position, count, onScope, onChange, onRename }: WidgetCardProps) {
  const by = widget.chart === 'bars' ? widget.query.dimensions[0] : undefined;
  // Bars that filter the page keep all of their own values, so that a second one can still be chosen.
  const spec = useMemo(
    () => scopedQuery(widget, { ...scope, filters: scope.filters.filter((filter) => filter.dimension !== by) }),
    [widget, scope, by],
  );
  const selected = useMemo(() => scope.filters.find((filter) => filter.dimension === by)?.values, [scope.filters, by]);
  const onSelect = useMemo(
    () => (by ? (value: string) => onScope({ filters: toggleValue(scope.filters, by, value) }) : undefined),
    [by, onScope, scope.filters],
  );
  const actions = (
    <WidgetMenu
      widget={widget}
      spec={spec}
      isFirst={position === 0}
      isLast={position === count - 1}
      onMove={(step) => onChange(moveWidget(widget.id, step), `Moved "${widget.title}" to place ${position + step + 1} of ${count}.`)}
      onResize={(size) => onChange(updateWidget(widget.id, { size }))}
      onRename={() => onRename(widget)}
      onRemove={() => onChange(removeWidget(widget.id), `Removed "${widget.title}".`, insertWidget(widget, position))}
    />
  );
  return (
    <DataCard
      title={widget.title}
      spec={spec}
      chart={widget.chart}
      selected={selected}
      onSelect={onSelect}
      actions={actions}
      className={cn(SPAN[widget.size], widget.chart !== 'kpi' && 'defer-paint')}
    />
  );
});

function DashboardView({ dashboard }: { dashboard: Dashboard }) {
  const [scope, setScope] = useScope({ range: dashboard.range, compare: dashboard.compare });
  const navigate = useNavigate();
  const toast = useToast();
  const { mutate } = useChangeDashboard(dashboard.id, (error) => toast({ message: `Your change was not saved. ${error.message}` }));
  const remove = useDeleteDashboard((error) => toast({ message: `The dashboard was not deleted. ${error.message}` }));
  const returnFocus = useReturnFocus();
  const [renaming, setRenaming] = useState<'dashboard' | Widget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const change = useCallback(
    (edit: Change, done?: string, undo?: Change) => {
      mutate(edit);
      if (done) toast({ message: done, ...(undo && { action: { label: 'Undo', run: () => mutate(undo) } }) });
    },
    [mutate, toast],
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dashboard.name}</h1>
          {dashboard.description && <p className="mt-1 text-muted-foreground">{dashboard.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="lg" onClick={() => setRenaming('dashboard')}>
            <PencilIcon />
            Rename
          </Button>
          <Button variant="outline" size="lg" onClick={() => setIsDeleting(true)}>
            <Trash2Icon />
            Delete
          </Button>
          <Button asChild size="lg">
            <Link to="/explore">
              <PlusIcon />
              Add a chart
            </Link>
          </Button>
        </div>
      </div>

      <section aria-label="Dates and filters" className="mt-4 flex flex-wrap items-end gap-3">
        <RangeSelect value={scope.range} onChange={(range) => setScope({ range })} />
        <CompareSelect value={scope.compare} onChange={(compare) => setScope({ compare })} />
        <FilterBar filters={scope.filters} onChange={(filters) => setScope({ filters })} />
      </section>

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {dashboard.widgets.map((widget, i) => (
          <WidgetCard
            key={widget.id}
            widget={widget}
            scope={scope}
            position={i}
            count={dashboard.widgets.length}
            onScope={setScope}
            onChange={change}
            onRename={setRenaming}
          />
        ))}
      </div>
      {dashboard.widgets.length === 0 && (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          This dashboard is empty. Find a chart in{' '}
          <Link to="/explore" className="font-medium text-primary underline underline-offset-4">
            Explore
          </Link>{' '}
          and save it here.
        </p>
      )}

      {renaming && (
        <FormDialog
          isOpen
          onOpenChange={() => setRenaming(null)}
          returnFocusTo={renaming === 'dashboard' ? undefined : menuId(renaming)}
          title={renaming === 'dashboard' ? 'Rename dashboard' : 'Rename chart'}
          description={renaming === 'dashboard' ? 'The new name shows for everyone who opens it.' : 'The data stays the same.'}
          submitLabel="Save name"
          fields={
            renaming === 'dashboard'
              ? [
                  { name: 'name', label: 'Name', value: dashboard.name, maxLength: 80 },
                  { name: 'description', label: 'Description', value: dashboard.description, isOptional: true, maxLength: 200 },
                ]
              : [{ name: 'name', label: 'Name', value: renaming.title, maxLength: 80 }]
          }
          onSubmit={({ name = '', description = '' }) => {
            change(renaming === 'dashboard' ? rename(name, description) : updateWidget(renaming.id, { title: name }));
            setRenaming(null);
          }}
        />
      )}

      <AlertDialog open={isDeleting} onOpenChange={setIsDeleting}>
        <AlertDialogContent {...returnFocus}>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{dashboard.name}"?</AlertDialogTitle>
            <AlertDialogDescription>Its {dashboard.widgets.length} charts go with it. This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                remove.mutate(dashboard.id, {
                  onSuccess: () => {
                    toast({ message: `Deleted "${dashboard.name}".` });
                    void navigate('/');
                  },
                })
              }
            >
              Delete dashboard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function DashboardPage() {
  const { id = '' } = useParams();
  const { data: dashboard, error, refetch } = useDashboard(id);
  usePageTitle(dashboard?.name ?? 'Dashboard');
  if (!dashboard) return error ? <ErrorMessage error={error} onRetry={() => void refetch()} /> : <Loading label="Loading the dashboard" />;
  return <DashboardView key={id} dashboard={dashboard} />;
}

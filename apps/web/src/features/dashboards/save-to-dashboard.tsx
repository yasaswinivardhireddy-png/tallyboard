import { type Chart, type QuerySpec, WIDGET_SIZES, type Widget } from '@tallyboard/core';
import { useChangeDashboard, useCreateDashboard, useDashboards } from '@tallyboard/core/react';
import { BookmarkPlusIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { FormDialog } from '@/components/form-dialog';
import { useToast } from '@/components/toaster';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { insertWidget } from '@/features/dashboards/changes';

const NEW = 'new';
const SIZE_LABELS: Record<Widget['size'], string> = { small: 'Small', medium: 'Half width', large: 'Full width' };
const defaultSize = (chart: Chart): Widget['size'] =>
  chart === 'kpi' ? 'small' : chart === 'bars' || chart === 'table' ? 'medium' : 'large';

type Props = { spec: QuerySpec; chart: Chart; title: string };

/** Saves the chart on screen to a dashboard, or to a new one. */
export function SaveToDashboard({ spec, chart, title }: Props) {
  const { data: dashboards = [] } = useDashboards();
  const [isOpen, setIsOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const [size, setSize] = useState<Widget['size']>();
  const target = chosen ?? dashboards[0]?.id ?? NEW;
  const change = useChangeDashboard(target);
  const create = useCreateDashboard();
  const navigate = useNavigate();
  const toast = useToast();
  const id = useId();

  const open = () => {
    // An error from the last attempt says nothing about this one.
    change.reset();
    create.reset();
    setIsOpen(true);
  };

  const save = (name: string, dashboardName: string) => {
    const widget: Widget = { id: crypto.randomUUID(), title: name, chart, size: size ?? defaultSize(chart), query: spec };
    const done = (dashboardId: string) => {
      setIsOpen(false);
      toast({
        message: `Saved "${name}".`,
        action: { label: 'Open the dashboard', run: () => void navigate(`/dashboards/${dashboardId}`) },
      });
    };
    if (target === NEW) {
      create.mutate(
        { name: dashboardName, description: '', range: spec.range, ...(spec.compare && { compare: spec.compare }), widgets: [widget] },
        { onSuccess: (created) => done(created.id) },
      );
    } else {
      change.mutate(insertWidget(widget), { onSuccess: () => done(target) });
    }
  };

  return (
    <>
      <Button onClick={open}>
        <BookmarkPlusIcon />
        Save to a dashboard
      </Button>
      <FormDialog
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        title="Save to a dashboard"
        description="The dates and filters of the dashboard will apply to this chart."
        submitLabel="Save chart"
        fields={[
          { name: 'title', label: 'Chart name', value: title.slice(0, 80), maxLength: 80 },
          ...(target === NEW ? [{ name: 'dashboard', label: 'Dashboard name', value: '', maxLength: 80 }] : []),
        ]}
        isPending={change.isPending || create.isPending}
        error={change.error ?? create.error}
        onSubmit={({ title: name = '', dashboard = '' }) => save(name, dashboard)}
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-dashboard`}>Dashboard</Label>
            <NativeSelect id={`${id}-dashboard`} className="w-full" value={target} onChange={({ target: { value } }) => setChosen(value)}>
              {dashboards.map((dashboard) => (
                <NativeSelectOption key={dashboard.id} value={dashboard.id}>
                  {dashboard.name}
                </NativeSelectOption>
              ))}
              <NativeSelectOption value={NEW}>New dashboard…</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-size`}>Size</Label>
            <NativeSelect
              id={`${id}-size`}
              className="w-full"
              value={size ?? defaultSize(chart)}
              onChange={({ target: { value } }) => setSize(value as Widget['size'])}
            >
              {WIDGET_SIZES.map((option) => (
                <NativeSelectOption key={option} value={option}>
                  {SIZE_LABELS[option]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        </div>
      </FormDialog>
    </>
  );
}

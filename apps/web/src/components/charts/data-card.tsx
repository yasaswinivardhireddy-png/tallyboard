import {
  type Chart,
  chartsFor,
  type DimensionId,
  describeResult,
  dimension,
  type MeasureId,
  type QueryResult,
  type QuerySpec,
} from '@tallyboard/core';
import { useData } from '@tallyboard/core/react';
import { cn } from 'cn';
import { ChartColumnIcon, Table2Icon } from 'lucide-react';
import { lazy, memo, type ReactNode, Suspense, useId, useRef, useState } from 'react';
import { BARS_SHOWN, BarList } from '@/components/charts/bar-list';
import { Heatmap } from '@/components/charts/heatmap';
import { Kpi } from '@/components/charts/kpi';
import { ResultTable } from '@/components/charts/result-table';
import { ErrorMessage } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useNearScreen } from '@/hooks/use-near-screen';

/** The chart library is the largest part of the app, so it is only downloaded when a line or an area is drawn. */
const TimeChart = lazy(() => import('@/components/charts/time-chart'));

/** The height that a chart will have, in rem. Reserving it keeps the page still while the data loads. */
function heightOf(spec: QuerySpec, chart: Chart): number {
  const members = (id: DimensionId | undefined) => (id ? dimension(id).values.length : 1);
  if (chart === 'kpi') return 6.25;
  if (chart === 'bars') {
    const rows = Math.min(spec.limit ?? members(spec.dimensions[0]), members(spec.dimensions[0]));
    return Math.min(rows, BARS_SHOWN) * 2 + (rows > BARS_SHOWN ? 2 : 0);
  }
  if (chart === 'heatmap') return members(spec.dimensions[0]) * 1.875 + 2;
  if (chart === 'table') return 22;
  const hasLegend = spec.dimensions.length > 0 || spec.measures.length > 1 || spec.compare !== undefined;
  return hasLegend ? 17.75 : 16;
}

type Selection = { selected?: readonly string[] | undefined; onSelect?: ((value: string) => void) | undefined };
type ViewProps = Selection & { spec: QuerySpec; chart: Chart; result: QueryResult; label: string };

const ResultView = memo(function ResultView({ spec, chart, result, label, selected, onSelect }: ViewProps) {
  const id = spec.measures[0] as MeasureId;
  if (result.rows.length === 0) return <p className="py-8 text-center text-muted-foreground">No sales match these filters.</p>;
  switch (chart) {
    case 'kpi':
      return <Kpi spec={spec} result={result} />;
    case 'bars':
      return <BarList id={id} by={spec.dimensions[0] as DimensionId} result={result} selected={selected} onSelect={onSelect} />;
    case 'heatmap':
      return <Heatmap spec={spec} result={result} />;
    case 'table':
      return <ResultTable spec={spec} result={result} label={label} />;
    default:
      return (
        <Suspense fallback={<Skeleton className="h-64 w-full" />}>
          <TimeChart spec={spec} result={result} kind={chart} />
        </Suspense>
      );
  }
});

type Props = Selection & {
  title: string;
  spec: QuerySpec;
  chart: Chart;
  level?: 'h2' | 'h3';
  actions?: ReactNode;
  className?: string;
};

/** One chart with its title, its text summary and a switch to a table. It loads when it comes near the screen. */
export const DataCard = memo(function DataCard({
  title,
  spec,
  chart,
  level: Heading = 'h2',
  actions,
  className,
  selected,
  onSelect,
}: Props) {
  const container = useRef<HTMLElement>(null);
  const isNear = useNearScreen(container);
  const id = useId();
  const [asTable, setAsTable] = useState(false);
  const canSwitch = chart !== 'kpi' && chart !== 'table';

  return (
    <section
      ref={container}
      aria-labelledby={`${id}-title`}
      className={cn('@container flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4', className)}
    >
      <header className="flex min-h-7 items-start justify-between gap-2">
        <Heading id={`${id}-title`} className={cn('font-medium', chart === 'kpi' && 'text-sm text-muted-foreground')}>
          {title}
        </Heading>
        <div className="-mt-0.5 -mr-1 flex shrink-0 items-center gap-1">
          {canSwitch && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Show "${title}" as a ${asTable ? 'chart' : 'table'}`}
              title={asTable ? 'Show as a chart' : 'Show as a table'}
              onClick={() => setAsTable(!asTable)}
            >
              {asTable ? <ChartColumnIcon /> : <Table2Icon />}
            </Button>
          )}
          {actions}
        </div>
      </header>
      {isNear ? (
        <CardBody
          title={title}
          spec={spec}
          chart={asTable && canSwitch ? 'table' : chart}
          selected={selected}
          onSelect={onSelect}
          height={heightOf(spec, chart)}
        />
      ) : (
        <div style={{ minHeight: `${heightOf(spec, chart)}rem` }} />
      )}
    </section>
  );
});

type BodyProps = Selection & { title: string; spec: QuerySpec; chart: Chart; height: number };

function CardBody({ title, spec, chart, height, selected, onSelect }: BodyProps) {
  const { data, error, isPlaceholderData, refetch } = useData(spec);
  const summaryId = useId();
  if (!data) {
    if (error) return <ErrorMessage error={error} onRetry={() => void refetch()} />;
    return (
      <div style={{ minHeight: `${height}rem` }} aria-busy="true">
        <span className="sr-only">Loading {title}</span>
        <Skeleton className="size-full" style={{ height: `${height}rem` }} />
      </div>
    );
  }
  const { spec: drawn, result } = data;
  const options = chartsFor(drawn);
  return (
    // The old numbers stay on screen, slightly faded, until the new ones arrive.
    <figure
      aria-label={title}
      aria-describedby={summaryId}
      aria-busy={isPlaceholderData}
      className={cn('m-0 transition-opacity', isPlaceholderData && 'opacity-60')}
    >
      <div style={{ minHeight: `${height}rem` }}>
        <ResultView
          spec={drawn}
          chart={options.includes(chart) ? chart : options[0]}
          result={result}
          label={title}
          selected={selected}
          onSelect={onSelect}
        />
      </div>
      <figcaption id={summaryId} className={chart === 'kpi' ? 'sr-only' : 'mt-3 text-sm text-muted-foreground'}>
        {describeResult(drawn, result)}
      </figcaption>
    </figure>
  );
}

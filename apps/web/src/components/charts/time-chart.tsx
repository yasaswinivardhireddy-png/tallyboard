import { formatValue, type QueryResult, type QuerySpec, type SeriesView, toSeries } from '@tallyboard/core';
import { useMemo } from 'react';
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/** Lines differ in dash pattern as well as in colour, so they can be told apart without seeing colours. */
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];
const DASHES = [undefined, '7 3', '2 3', '10 3 2 3', '4 2'];
const PREVIOUS = { stroke: 'var(--muted-foreground)', dash: '4 4' };

const styleOf = (series: SeriesView['series'][number], i: number) =>
  series.isPrevious ? PREVIOUS : { stroke: COLORS[i % COLORS.length] as string, dash: DASHES[i % DASHES.length] };

type TipProps = { active?: boolean; label?: unknown; view: SeriesView };

function Tip({ active, label, view }: TipProps) {
  const point = view.points.find((p) => p.time === label);
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="font-medium">{point.label}</p>
      <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5">
        {view.series.map((series) => (
          <div key={series.key} className="contents">
            <dt className="text-muted-foreground">{series.name}</dt>
            <dd className="text-right font-medium tabular-nums">{formatValue(point.values[series.key], series.format, true)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Legend({ view }: { view: SeriesView }) {
  if (view.series.length < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {view.series.map((series, i) => {
        const { stroke, dash } = styleOf(series, i);
        return (
          <li key={series.key} className="flex items-center gap-1.5">
            <svg viewBox="0 0 22 4" className="h-1 w-5.5" aria-hidden="true">
              <line x1="0" y1="2" x2="22" y2="2" stroke={stroke} strokeWidth="3" strokeDasharray={dash} />
            </svg>
            {series.name}
          </li>
        );
      })}
    </ul>
  );
}

type Props = { spec: QuerySpec; result: QueryResult; kind: 'line' | 'area' };

export default function TimeChart({ spec, result, kind }: Props) {
  const view = useMemo(() => toSeries(spec, result), [spec, result]);
  const labels = useMemo(() => new Map(view.points.map((p) => [p.time, p.label])), [view]);
  const Chart = kind === 'area' ? AreaChart : LineChart;
  return (
    <div>
      <Legend view={view} />
      <div className="h-64 text-xs">
        <ResponsiveContainer width="100%" height="100%">
          <Chart data={view.points} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="time"
              tickFormatter={(time: string) => labels.get(time) ?? time}
              tickLine={false}
              axisLine={false}
              minTickGap={28}
              tickMargin={8}
              tick={{ fill: 'var(--muted-foreground)' }}
            />
            <YAxis
              width={56}
              tickFormatter={(value: number) => formatValue(value, view.format, true)}
              tickLine={false}
              axisLine={false}
              // A rate rarely starts near zero, so its axis fits the data. A sum always starts at zero.
              domain={view.format === 'percent' ? ['auto', 'auto'] : [0, 'auto']}
              tick={{ fill: 'var(--muted-foreground)' }}
            />
            <Tooltip content={<Tip view={view} />} isAnimationActive={false} />
            {view.series.map((series, i) => {
              const { stroke, dash } = styleOf(series, i);
              const shared = {
                key: series.key,
                dataKey: (point: SeriesView['points'][number]) => point.values[series.key],
                name: series.name,
                stroke,
                strokeWidth: series.isPrevious ? 1.5 : 2,
                strokeDasharray: dash,
                isAnimationActive: false,
                dot: false,
              } as const;
              return kind === 'area' ? (
                <Area {...shared} key={series.key} stackId="all" fill={stroke} fillOpacity={0.22} type="linear" />
              ) : (
                <Line {...shared} key={series.key} type="linear" />
              );
            })}
          </Chart>
        </ResponsiveContainer>
      </div>
      {view.notes.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{view.notes.join(' ')}</p>}
    </div>
  );
}

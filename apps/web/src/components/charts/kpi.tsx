import {
  type Change,
  changeOf,
  formatValue,
  type MeasureId,
  measure,
  type QueryResult,
  type QuerySpec,
  wholePeriods,
} from '@tallyboard/core';
import { cn } from 'cn';
import { ArrowDownIcon, ArrowUpIcon, MinusIcon } from 'lucide-react';
import { memo } from 'react';

const TONES: Record<Change['tone'], string> = { good: 'text-good', bad: 'text-bad', neutral: 'text-muted-foreground' };

/** The arrow and the words carry the meaning. The colour only repeats it. */
export function ChangeText({ change, className }: { change: Change; className?: string }) {
  const Icon = change.ratio === 0 || change.tone === 'neutral' ? MinusIcon : change.ratio > 0 ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span className={cn('inline-flex items-center gap-1 font-medium', TONES[change.tone], className)}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {change.text}
    </span>
  );
}

const WIDTH = 120;
const HEIGHT = 32;

/** A small line without axes. It is hidden from screen readers, because the number next to it says the same. */
const Sparkline = memo(function Sparkline({ values }: { values: readonly (number | null)[] }) {
  const known = values.filter((v) => v !== null);
  if (known.length < 2) return null;
  const low = Math.min(...known);
  const span = Math.max(...known) - low || 1;
  const points = values.flatMap((value, i) =>
    value === null
      ? []
      : [`${((i / (values.length - 1)) * WIDTH).toFixed(1)},${(HEIGHT - 2 - ((value - low) / span) * (HEIGHT - 4)).toFixed(1)}`],
  );
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="h-8 w-full text-chart-1" aria-hidden="true">
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
});

type Props = { spec: QuerySpec; result: QueryResult };

export function Kpi({ spec, result }: Props) {
  const definition = measure(spec.measures[0] as MeasureId);
  const value = result.totals.values[0];
  const change = changeOf(value, result.totals.previous?.[0], definition);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-2xl font-semibold tracking-tight tabular-nums">{formatValue(value, definition.format, true)}</p>
      <p className="min-h-5 text-sm text-muted-foreground">
        {spec.compare && !result.previousRange && `No data for the ${spec.compare === 'previous_year' ? 'year' : 'period'} before`}
        {change && (
          <>
            <ChangeText change={change} /> on the {spec.compare === 'previous_year' ? 'year' : 'period'} before
          </>
        )}
      </p>
      <Sparkline values={wholePeriods(spec, result).map((row) => row.values[0] ?? null)} />
    </div>
  );
}

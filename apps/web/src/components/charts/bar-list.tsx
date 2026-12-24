import { changeOf, type DimensionId, dimension, formatValue, type MeasureId, measure, type QueryResult } from '@tallyboard/core';
import { cn } from 'cn';
import { useState } from 'react';
import { ChangeText } from '@/components/charts/kpi';
import { Button } from '@/components/ui/button';

export const BARS_SHOWN = 10;

type Props = {
  id: MeasureId;
  by: DimensionId;
  result: QueryResult;
  selected?: readonly string[] | undefined;
  /** Makes every bar a button that filters the rest of the page. */
  onSelect?: ((value: string) => void) | undefined;
};

export function BarList({ id, by, result, selected = [], onSelect }: Props) {
  const [showsAll, setShowsAll] = useState(false);
  const { format } = measure(id);
  const { plural } = dimension(by);
  const hasPrevious = result.rows.some((row) => row.previous);
  const rows = showsAll ? result.rows : result.rows.slice(0, BARS_SHOWN);
  const highest = Math.max(...result.rows.map((row) => row.values[0] ?? 0), Number.MIN_VALUE);

  return (
    <>
      <ul className="flex flex-col">
        {rows.map((row) => {
          const name = row.keys[0] as string;
          const value = row.values[0] ?? null;
          const change = changeOf(value, row.previous?.[0], measure(id));
          const isSelected = selected.includes(name);
          const isFaded = selected.length > 0 && !isSelected;
          const content = (
            <>
              <span className="truncate text-left">{name}</span>
              <span className="h-3 w-full" aria-hidden="true">
                <span
                  data-bar=""
                  className={cn('block h-3 min-w-0.5 rounded-sm bg-chart-1 transition-[width]', isFaded && 'opacity-35')}
                  style={{ width: `${((value ?? 0) / highest) * 100}%` }}
                />
              </span>
              <span className="text-right font-medium tabular-nums">{formatValue(value, format, true)}</span>
              {hasPrevious && <span className="hidden justify-end text-xs @md:flex">{change && <ChangeText change={change} />}</span>}
            </>
          );
          const layout = cn(
            'grid h-8 w-full grid-cols-[minmax(5.5rem,30%)_1fr_4rem] items-center gap-3 rounded-md px-1.5 text-sm',
            hasPrevious && '@md:grid-cols-[minmax(6.5rem,26%)_1fr_4rem_6.5rem]',
          );
          return (
            <li key={name}>
              {onSelect ? (
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelect(name)}
                  className={cn(layout, 'cursor-pointer hover:bg-muted', isSelected && 'bg-muted font-medium')}
                >
                  {content}
                </button>
              ) : (
                <div className={layout}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
      {result.rows.length > BARS_SHOWN && (
        <Button variant="ghost" size="sm" className="mt-1" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? `Show the first ${BARS_SHOWN}` : `Show all ${result.rows.length} ${plural}`}
        </Button>
      )}
    </>
  );
}

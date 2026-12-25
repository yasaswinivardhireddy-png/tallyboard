import { type DimensionId, dimension, formatValue, type QueryResult, type QuerySpec, toGrid } from '@tallyboard/core';
import { cn } from 'cn';

/** A table whose cells are coloured by value. Because it is a real table, a screen reader reads it as one. */
export function Heatmap({ spec, result }: { spec: QuerySpec; result: QueryResult }) {
  const { columns, rows, format } = toGrid(spec, result);
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls has to be reachable with the keyboard
    <section className="overflow-x-auto rounded-md" tabIndex={0} aria-label="Heatmap, scrolls sideways">
      <table className="w-full min-w-xl border-separate border-spacing-0.5 text-sm">
        <thead>
          <tr>
            <th scope="col" className="w-32 text-left font-medium text-muted-foreground">
              {dimension(spec.dimensions[0] as DimensionId).label}
            </th>
            {columns.map(({ key, label }) => (
              <th key={key} scope="col" className="px-1 pb-1 text-right font-medium text-muted-foreground">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row" className="pr-2 text-left font-normal whitespace-nowrap">
                {row.name}
              </th>
              {row.cells.map((cell, i) => (
                <td
                  key={columns[i]?.key}
                  data-cell=""
                  className={cn(
                    'h-7 rounded-sm px-2 text-right tabular-nums',
                    cell.strength > 0.5 ? 'text-primary-foreground' : 'text-foreground',
                  )}
                  // The jump from 38% to 62% skips the middle, where neither dark nor light text has enough contrast.
                  style={{
                    backgroundColor: `color-mix(in oklab, var(--primary) ${Math.round(cell.strength > 0.5 ? 78 + (cell.strength - 0.5) * 44 : 6 + cell.strength * 44)}%, var(--card))`,
                  }}
                >
                  {formatValue(cell.value, format, true)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

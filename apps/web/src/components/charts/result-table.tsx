import { changeOf, dimension, formatDate, formatPeriod, formatValue, measure, type QueryResult, type QuerySpec } from '@tallyboard/core';
import { useState } from 'react';
import { ChangeText } from '@/components/charts/kpi';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/** Drawing thousands of rows at once would make the page slow, so they come in steps. */
const STEP = 200;

export function ResultTable({ spec, result, label }: { spec: QuerySpec; result: QueryResult; label: string }) {
  const hasPrevious = result.rows.some((row) => row.previous);
  const [shown, setShown] = useState(STEP);
  const rows = result.rows.slice(0, shown);
  const isTotalOnly = !spec.grain && spec.dimensions.length === 0;
  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls has to be reachable with the keyboard */}
      <section className="max-h-88 overflow-auto rounded-md border" tabIndex={0} aria-label={`${label}, table`}>
        <Table>
          <TableHeader className="sticky top-0 bg-muted">
            <TableRow>
              {spec.grain && <TableHead scope="col">Date</TableHead>}
              {spec.dimensions.map((id) => (
                <TableHead key={id} scope="col">
                  {dimension(id).label}
                </TableHead>
              ))}
              {isTotalOnly && <TableHead scope="col">Dates</TableHead>}
              {spec.measures.map((id) => (
                <TableHead key={id} scope="col" className="text-right">
                  {measure(id).label}
                </TableHead>
              ))}
              {hasPrevious && (
                <TableHead scope="col" className="text-right">
                  Change
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const names = [
                ...(row.time
                  ? [spec.grain === 'day' || spec.grain === 'week' ? formatDate(row.time) : formatPeriod(row.time, spec.grain ?? 'day')]
                  : []),
                ...row.keys,
                ...(isTotalOnly ? [`${formatDate(result.range.from)} to ${formatDate(result.range.to)}`] : []),
              ];
              const change = changeOf(row.values[0], row.previous?.[0], measure(spec.measures[0] as (typeof spec.measures)[number]));
              return (
                <TableRow key={names.join('|')}>
                  {names.map((name, i) =>
                    i === 0 ? (
                      <TableHead key={name} scope="row" className="font-normal">
                        {name}
                      </TableHead>
                    ) : (
                      <TableCell key={name}>{name}</TableCell>
                    ),
                  )}
                  {spec.measures.map((id, i) => (
                    <TableCell key={id} className="text-right tabular-nums">
                      {formatValue(row.values[i], measure(id).format)}
                    </TableCell>
                  ))}
                  {hasPrevious && <TableCell className="text-right">{change ? <ChangeText change={change} /> : 'No data'}</TableCell>}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </section>
      {result.rows.length > shown && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShown(shown + STEP)}>
          Show {Math.min(STEP, result.rows.length - shown)} more of {result.rows.length.toLocaleString('en-US')} rows
        </Button>
      )}
    </>
  );
}

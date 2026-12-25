import { type Compare, formatDate, formatValue, type RowSort, type SalesRow } from '@tallyboard/core';
import { useRows } from '@tallyboard/core/react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from 'cn';
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon, DownloadIcon } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorMessage } from '@/components/feedback';
import { RangeSelect } from '@/components/filters/date-range';
import { FilterBar } from '@/components/filters/filter-bar';
import { Button } from '@/components/ui/button';
import { usePageTitle } from '@/hooks/use-page-title';
import { download, rowsToCsv } from '@/lib/csv';
import { useScope } from '@/lib/url-state';

const ROW_HEIGHT = 36;
const PAGE_SIZE = 200;
/** Starts loading the next page this many rows before the end, so scrolling rarely has to wait. */
const LOAD_AHEAD = 80;

type Column = { key: keyof SalesRow; label: string; width: string; sort?: RowSort['by']; show: (row: SalesRow) => string };

const COLUMNS: readonly Column[] = [
  { key: 'date', label: 'Date', width: 'w-32', sort: 'date', show: (row) => formatDate(row.date) },
  { key: 'store', label: 'Store', width: 'w-36', show: (row) => row.store },
  { key: 'state', label: 'State', width: 'w-36', show: (row) => row.state },
  { key: 'department', label: 'Department', width: 'w-40', show: (row) => row.department },
  { key: 'channel', label: 'Channel', width: 'w-28', show: (row) => row.channel },
  { key: 'sales', label: 'Net sales', width: 'w-32', sort: 'sales', show: (row) => formatValue(row.sales, 'currency') },
  { key: 'units', label: 'Units', width: 'w-24', sort: 'units', show: (row) => formatValue(row.units, 'number') },
  { key: 'orders', label: 'Orders', width: 'w-24', sort: 'orders', show: (row) => formatValue(row.orders, 'number') },
  { key: 'margin', label: 'Margin', width: 'w-28', sort: 'margin', show: (row) => formatValue(row.margin, 'currency') },
  { key: 'returns', label: 'Returns', width: 'w-28', sort: 'returns', show: (row) => formatValue(row.returns, 'currency') },
];
const isNumber = (column: Column) => column.sort !== undefined && column.sort !== 'date';

/** Memoized, because scrolling renders the table many times a second while most rows stay the same. */
const Row = memo(function Row({ row, index }: { row: SalesRow; index: number }) {
  return (
    <tr aria-rowindex={index + 2} style={{ height: ROW_HEIGHT }} className="border-b hover:bg-muted">
      {COLUMNS.map((column) => (
        <td key={column.key} className={cn('truncate px-3', isNumber(column) && 'text-right tabular-nums')}>
          {column.show(row)}
        </td>
      ))}
    </tr>
  );
});

/** Stands in for the rows that are not in the document, so the scroll bar has the right size. */
function Spacer({ height }: { height: number }) {
  return (
    <tbody aria-hidden="true">
      <tr style={{ height }} />
    </tbody>
  );
}

function SortableHeader({ column, sort, onSort }: { column: Column; sort: RowSort; onSort: (sort: RowSort) => void }) {
  const isSorted = column.sort === sort.by;
  const Icon = !isSorted ? ChevronsUpDownIcon : sort.direction === 'desc' ? ArrowDownIcon : ArrowUpIcon;
  return (
    <th
      scope="col"
      aria-sort={isSorted ? (sort.direction === 'desc' ? 'descending' : 'ascending') : undefined}
      className={cn('h-10 px-3 text-left font-medium', column.width, isNumber(column) && 'text-right')}
    >
      {column.sort ? (
        <button
          type="button"
          className={cn('inline-flex min-h-6 items-center gap-1 rounded-sm hover:text-primary', isNumber(column) && 'flex-row-reverse')}
          onClick={() => onSort({ by: column.sort as RowSort['by'], direction: isSorted && sort.direction === 'desc' ? 'asc' : 'desc' })}
        >
          {column.label}
          <Icon className={cn('size-3.5', !isSorted && 'text-muted-foreground')} aria-hidden="true" />
        </button>
      ) : (
        column.label
      )}
    </th>
  );
}

const DEFAULTS = { range: 'last_28_days' as const, compare: undefined as Compare | undefined };

/**
 * Raw rows, all 1.3 million of them. Pages are fetched while scrolling, and only the rows on screen are in the
 * document, so row 50,000 costs as much as row 50.
 */
export default function RowsPage() {
  usePageTitle('Rows');
  const [scope, setScope] = useScope(DEFAULTS);
  const [sort, setSort] = useState<RowSort>({ by: 'date', direction: 'desc' });
  const view = useMemo(() => ({ range: scope.range, filters: scope.filters, sort, limit: PAGE_SIZE }), [scope, sort]);
  const { data, error, fetchNextPage, hasNextPage, isFetchingNextPage, isPlaceholderData, refetch } = useRows(view);
  const rows = useMemo(() => data?.pages.flatMap((page) => page.rows) ?? [], [data]);
  const total = data?.pages[0]?.total ?? 0;

  const scroller = useRef<HTMLElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });
  const items = virtual.getVirtualItems();
  const lastShown = items.at(-1)?.index ?? 0;

  useEffect(() => {
    // After an error a person decides when to try again. Otherwise every failure would start the next request.
    if (!error && lastShown >= rows.length - LOAD_AHEAD && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [error, lastShown, rows.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  // A new filter or sort order is a new list, so it starts at the top.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view is the reason to scroll, not an input
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [view]);

  const before = items[0]?.start ?? 0;
  const after = virtual.getTotalSize() - (items.at(-1)?.end ?? 0);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Rows</h1>
      <p className="mt-1 text-muted-foreground">
        Sales per day, store, department and channel. Everything else is computed from these rows.
      </p>
      <section aria-label="Dates and filters" className="mt-4 flex flex-wrap items-end gap-3">
        <RangeSelect value={scope.range} onChange={(range) => setScope({ range })} />
        <FilterBar filters={scope.filters} onChange={(filters) => setScope({ filters })} />
        <Button
          variant="outline"
          className="ml-auto"
          disabled={rows.length === 0}
          onClick={() => download('tallyboard-rows.csv', rowsToCsv(rows))}
        >
          <DownloadIcon />
          Download loaded rows
        </Button>
      </section>
      <p role="status" className="mt-4 text-sm text-muted-foreground">
        {data ? `${total.toLocaleString('en-US')} ${total === 1 ? 'row' : 'rows'}` : 'Loading rows…'}
      </p>
      {error && <ErrorMessage error={error} onRetry={() => void (data ? fetchNextPage() : refetch())} />}
      {(data || !error) && (
        <section
          ref={scroller}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls has to be reachable with the keyboard
          tabIndex={0}
          aria-label="Sales rows"
          className="mt-2 h-[min(70vh,44rem)] overflow-auto rounded-xl border bg-card"
        >
          <table className="w-full min-w-5xl table-fixed text-sm" aria-rowcount={total + 1} aria-busy={isPlaceholderData}>
            <thead className="sticky top-0 z-10 bg-muted">
              <tr aria-rowindex={1}>
                {COLUMNS.map((column) => (
                  <SortableHeader key={column.key} column={column} sort={sort} onSort={setSort} />
                ))}
              </tr>
            </thead>
            <Spacer height={before} />
            <tbody className={cn(isPlaceholderData && 'opacity-60')}>
              {items.map((item) => (
                <Row key={item.key} row={rows[item.index] as SalesRow} index={item.index} />
              ))}
            </tbody>
            <Spacer height={after} />
          </table>
        </section>
      )}
    </>
  );
}

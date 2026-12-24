import type { DateRange } from '../dates.ts';
import { fromDay, resolveRange } from '../dates.ts';
import { BASE_MEASURES, type BaseMeasure, DIMENSIONS, dimension, STORES } from '../model.ts';
import type { Filter } from '../spec.ts';
import type { Dataset } from './dataset.ts';
import { dimensionCodes } from './query.ts';

export type SalesRow = {
  id: number;
  date: string;
  store: string;
  state: string;
  department: string;
  channel: string;
  sales: number;
  units: number;
  orders: number;
  margin: number;
  returns: number;
};

export type RowSort = { by: 'date' | BaseMeasure; direction: 'asc' | 'desc' };
export type RowsRequest = { range: DateRange; filters: Filter[]; sort: RowSort; limit: number; cursor?: string | undefined };
export type RowsPage = { rows: SalesRow[]; total: number; nextCursor: string | null };

const orders = new WeakMap<Dataset, Partial<Record<BaseMeasure, Uint32Array>>>();

/**
 * Row numbers sorted by one measure, computed once and kept. Value and row number are packed into one float
 * (31 bits + 21 bits fits in the 53 that are exact), because sorting plain numbers is far faster than using a comparator.
 */
function sortedBy(ds: Dataset, name: BaseMeasure): Uint32Array {
  const cached = orders.get(ds) ?? {};
  orders.set(ds, cached);
  const known = cached[name];
  if (known) return known;
  const packed = new Float64Array(ds.rows);
  const column = ds[name];
  for (let i = 0; i < ds.rows; i++) packed[i] = column[i]! * 2 ** 21 + i;
  packed.sort();
  const order = Uint32Array.from(packed, (value) => value % 2 ** 21);
  cached[name] = order;
  return order;
}

/** Reads one page of raw rows. The cursor is a position in the sorted order, so later pages cost the same as the first. */
export function listRows(ds: Dataset, request: RowsRequest): RowsPage {
  const [from, to] = resolveRange(request.range, ds.firstDay, ds.lastDay);
  const keep = {
    day: new Uint8Array(ds.rows / ds.rowsPerDay),
    store: new Uint8Array(60),
    department: new Uint8Array(10),
    channel: new Uint8Array(3),
  };
  keep.day.fill(1, Math.max(from - ds.firstDay, 0), Math.max(Math.min(to, ds.lastDay) - ds.firstDay + 1, 0));
  keep.store.fill(1);
  keep.department.fill(1);
  keep.channel.fill(1);
  for (const filter of request.filters) {
    const column =
      filter.dimension === 'weekday'
        ? 'day'
        : filter.dimension === 'department' || filter.dimension === 'channel'
          ? filter.dimension
          : 'store';
    const kept = new Set(filter.values.map((v) => dimension(filter.dimension).values.indexOf(v)));
    dimensionCodes(ds, filter.dimension).forEach((value, code) => {
      if (!kept.has(value)) keep[column][code] = 0;
    });
  }
  const isKept = (i: number) =>
    (keep.day[ds.day[i]!]! & keep.store[ds.store[i]!]! & keep.department[ds.department[i]!]! & keep.channel[ds.channel[i]!]!) === 1;

  const count = (flags: Uint8Array) => flags.reduce((n, flag) => n + flag, 0);
  const total = count(keep.day) * count(keep.store) * count(keep.department) * count(keep.channel);

  const order = request.sort.by === 'date' ? undefined : sortedBy(ds, request.sort.by);
  const descending = request.sort.direction === 'desc';
  let position = request.cursor === undefined ? 0 : Number.parseInt(request.cursor, 36);
  if (!Number.isInteger(position) || position < 0) position = 0;

  const rows: SalesRow[] = [];
  for (; position < ds.rows && rows.length < request.limit; position++) {
    const at = descending ? ds.rows - 1 - position : position;
    const i = order ? order[at]! : at;
    if (isKept(i)) rows.push(readRow(ds, i));
  }
  const isLastPage = rows.length < request.limit || position >= ds.rows;
  return { rows, total, nextCursor: isLastPage ? null : position.toString(36) };
}

function readRow(ds: Dataset, i: number): SalesRow {
  const store = STORES[ds.store[i]!]!;
  const numbers = Object.fromEntries(
    BASE_MEASURES.map((name) => [name, name === 'units' || name === 'orders' ? ds[name][i]! : ds[name][i]! / 100]),
  ) as Record<BaseMeasure, number>;
  return {
    id: i,
    date: fromDay(ds.firstDay + ds.day[i]!),
    store: store.name,
    state: store.state,
    department: DIMENSIONS.department.values[ds.department[i]!]!,
    channel: DIMENSIONS.channel.values[ds.channel[i]!]!,
    ...numbers,
  };
}

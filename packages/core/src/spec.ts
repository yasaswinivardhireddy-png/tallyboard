import * as z from 'zod/mini';
import { canonicalSpec } from './canonical.ts';
import { isIsoDate, RANGE_PRESETS } from './dates.ts';
import { DIMENSION_IDS, dimension, GRAINS, MEASURE_IDS } from './model.ts';

/**
 * A query is data, never code. Every query, whether it comes from a click, a shared link, a saved dashboard or a
 * language model, has to pass this schema, so nothing outside the semantic model can be asked for.
 */

const isoDate = z.string().check(z.refine(isIsoDate, 'Use a real date written as YYYY-MM-DD.'));

export const dateRangeSchema = z.union([
  z.enum(RANGE_PRESETS),
  z
    .strictObject({ from: isoDate, to: isoDate })
    .check(z.refine((range) => range.from <= range.to, 'The start date is after the end date.')),
]);

export const filterSchema = z
  .strictObject({
    dimension: z.enum(DIMENSION_IDS),
    // An empty list keeps nothing. It happens when a dashboard and one of its charts filter by different values.
    values: z.array(z.string()).check(z.maxLength(60)),
  })
  .check(
    z.refine((filter) => filter.values.every((v) => dimension(filter.dimension).values.includes(v)), 'Unknown value for this dimension.'),
  );
export type Filter = z.infer<typeof filterSchema>;

export const compareSchema = z.enum(['previous_period', 'previous_year']);

export const querySpecSchema = z.strictObject({
  measures: z.array(z.enum(MEASURE_IDS)).check(z.minLength(1), z.maxLength(4)),
  dimensions: z.array(z.enum(DIMENSION_IDS)).check(z.maxLength(2)),
  grain: z.optional(z.enum(GRAINS)),
  range: dateRangeSchema,
  filters: z.array(filterSchema).check(z.maxLength(DIMENSION_IDS.length)),
  compare: z.optional(compareSchema),
  sort: z.optional(z.strictObject({ by: z.enum(MEASURE_IDS), direction: z.enum(['asc', 'desc']) })),
  limit: z.optional(z.int().check(z.gte(1), z.lte(100))),
});
export type QuerySpec = z.infer<typeof querySpecSchema>;

export const CHARTS = ['kpi', 'line', 'area', 'bars', 'heatmap', 'table'] as const;
export type Chart = (typeof CHARTS)[number];
export const WIDGET_SIZES = ['small', 'medium', 'large'] as const;

const title = z.string().check(z.trim(), z.minLength(1), z.maxLength(80));

export const widgetSchema = z.strictObject({
  id: z.string().check(z.minLength(1), z.maxLength(40)),
  title,
  chart: z.enum(CHARTS),
  size: z.enum(WIDGET_SIZES),
  query: querySpecSchema,
});
export type Widget = z.infer<typeof widgetSchema>;

/** The part of a dashboard that a person edits. The server adds the id, version and time. */
export const dashboardInputSchema = z.strictObject({
  name: title,
  description: z.string().check(z.trim(), z.maxLength(200)),
  range: dateRangeSchema,
  compare: z.optional(compareSchema),
  widgets: z.array(widgetSchema).check(z.maxLength(24)),
});
export type DashboardInput = z.infer<typeof dashboardInputSchema>;

export type Dashboard = DashboardInput & { id: string; version: number; updatedAt: string };
export type DashboardSummary = { id: string; name: string; description: string; widgets: number; updatedAt: string };

/** The date range and filters of a dashboard apply to every widget on it. */
export function scopedQuery(widget: Widget, scope: Pick<QuerySpec, 'range' | 'compare' | 'filters'>): QuerySpec {
  return canonicalSpec({
    ...widget.query,
    range: scope.range,
    compare: widget.chart === 'heatmap' || widget.chart === 'area' ? undefined : scope.compare,
    filters: [...widget.query.filters, ...scope.filters],
  });
}

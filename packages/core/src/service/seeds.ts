import type { Grain, MeasureId } from '../model.ts';
import type { Chart, DashboardInput, QuerySpec, Widget } from '../spec.ts';

type Split = Partial<Pick<QuerySpec, 'dimensions' | 'grain' | 'filters' | 'limit'>>;

function widget(id: string, title: string, chart: Chart, size: Widget['size'], measures: MeasureId[], split: Split = {}): Widget {
  return { id, title, chart, size, query: { measures, dimensions: [], range: 'last_90_days', filters: [], ...split } };
}

const weekly: { grain: Grain } = { grain: 'week' };

/** Dashboards that every new account starts with. */
export const SEED_DASHBOARDS: readonly (DashboardInput & { id: string })[] = [
  {
    id: 'overview',
    name: 'Trading overview',
    description: 'How the business is doing, compared with last year.',
    range: 'last_90_days',
    compare: 'previous_year',
    widgets: [
      widget('sales', 'Net sales', 'kpi', 'small', ['sales'], weekly),
      widget('orders', 'Orders', 'kpi', 'small', ['orders'], weekly),
      widget('margin', 'Margin rate', 'kpi', 'small', ['margin_rate'], weekly),
      widget('returns', 'Return rate', 'kpi', 'small', ['return_rate'], weekly),
      widget('trend', 'Net sales by day', 'line', 'large', ['sales'], { grain: 'day' }),
      widget('departments', 'Net sales by department', 'bars', 'medium', ['sales'], { dimensions: ['department'] }),
      widget('states', 'Net sales by state', 'bars', 'medium', ['sales'], { dimensions: ['state'] }),
      widget('week', 'When each department sells', 'heatmap', 'large', ['sales'], { dimensions: ['department', 'weekday'] }),
    ],
  },
  {
    id: 'online',
    name: 'Online growth',
    description: 'Pickup and delivery against in-store sales.',
    range: 'last_12_months',
    compare: 'previous_year',
    widgets: [
      widget('channels', 'Net sales by channel', 'area', 'large', ['sales'], { dimensions: ['channel'], grain: 'month' }),
      widget('basket', 'Average basket by channel', 'bars', 'medium', ['basket'], { dimensions: ['channel'] }),
      widget('delivered', 'Delivery sales by department', 'bars', 'medium', ['sales'], {
        dimensions: ['department'],
        filters: [{ dimension: 'channel', values: ['Delivery'] }],
      }),
    ],
  },
  {
    id: 'returns',
    name: 'Returns watch',
    description: 'Where goods come back, and what it costs.',
    range: 'last_90_days',
    compare: 'previous_period',
    widgets: [
      widget('rate', 'Return rate by week', 'line', 'large', ['return_rate'], weekly),
      widget('by-department', 'Return rate by department', 'bars', 'medium', ['return_rate'], { dimensions: ['department'] }),
      widget('stores', 'Stores with the most returns', 'table', 'medium', ['returns', 'return_rate'], { dimensions: ['store'], limit: 10 }),
    ],
  },
];

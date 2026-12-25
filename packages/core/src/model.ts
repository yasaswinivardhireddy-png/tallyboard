/**
 * The semantic model: what can be measured, what it can be split by, and how each value is shown.
 * The server, the web app, the mobile app and the language model prompt all read this one definition.
 */

export const GRAINS = ['day', 'week', 'month', 'quarter'] as const;
export type Grain = (typeof GRAINS)[number];

/** Columns stored for every sales row. Every measure is a sum of one of them, or a ratio of two sums. */
export const BASE_MEASURES = ['sales', 'units', 'orders', 'margin', 'returns'] as const;
export type BaseMeasure = (typeof BASE_MEASURES)[number];

export type ValueFormat = 'currency' | 'number' | 'percent';

type MeasureDefinition = {
  label: string;
  description: string;
  format: ValueFormat;
  /** Ratios are always computed from the summed parts. Averaging a rate across stores gives a wrong answer. */
  of: BaseMeasure | { numerator: BaseMeasure; denominator: BaseMeasure };
  /** Whether a rise is good news, which decides the colour of a change. */
  goodWhen: 'up' | 'down';
  synonyms: readonly string[];
};

export const MEASURES = {
  sales: {
    label: 'Net sales',
    description: 'Revenue after discounts, before returns.',
    format: 'currency',
    of: 'sales',
    goodWhen: 'up',
    synonyms: ['sales', 'revenue', 'net sales', 'turnover', 'sold for', 'takings'],
  },
  units: {
    label: 'Units sold',
    description: 'Number of items sold.',
    format: 'number',
    of: 'units',
    goodWhen: 'up',
    synonyms: ['units', 'items', 'quantity', 'units sold', 'items sold', 'volume', 'pieces'],
  },
  orders: {
    label: 'Orders',
    description: 'Number of checkouts, in store and online.',
    format: 'number',
    of: 'orders',
    goodWhen: 'up',
    synonyms: ['orders', 'transactions', 'checkouts', 'purchases', 'baskets'],
  },
  margin: {
    label: 'Gross margin',
    description: 'Net sales minus the cost of the goods.',
    format: 'currency',
    of: 'margin',
    goodWhen: 'up',
    synonyms: ['margin', 'gross margin', 'profit', 'gross profit'],
  },
  returns: {
    label: 'Returns',
    description: 'Value of goods that customers brought back.',
    format: 'currency',
    of: 'returns',
    goodWhen: 'down',
    synonyms: ['returns', 'refunds', 'returned goods', 'return', 'returned', 'brought back', 'sent back'],
  },
  margin_rate: {
    label: 'Margin rate',
    description: 'Gross margin as a share of net sales.',
    format: 'percent',
    of: { numerator: 'margin', denominator: 'sales' },
    goodWhen: 'up',
    synonyms: ['margin rate', 'margin percentage', 'margin percent', 'profit rate', 'profitability', 'profit margin', 'margin %'],
  },
  return_rate: {
    label: 'Return rate',
    description: 'Returns as a share of net sales.',
    format: 'percent',
    of: { numerator: 'returns', denominator: 'sales' },
    goodWhen: 'down',
    synonyms: ['return rate', 'refund rate', 'returns rate', 'return percentage', 'share of returns'],
  },
  basket: {
    label: 'Average basket',
    description: 'Net sales per order.',
    format: 'currency',
    of: { numerator: 'sales', denominator: 'orders' },
    goodWhen: 'up',
    synonyms: ['average basket', 'basket size', 'average order value', 'aov', 'basket', 'spend per order', 'average order'],
  },
} as const satisfies Record<string, MeasureDefinition>;

export type MeasureId = keyof typeof MEASURES;
export const MEASURE_IDS = Object.keys(MEASURES) as [MeasureId, ...MeasureId[]];

export function measure(id: MeasureId): MeasureDefinition {
  return MEASURES[id];
}

/** Five stores in each of twelve states. All of the data is synthetic. */
const GEOGRAPHY = {
  Northeast: {
    'New York': ['Albany', 'Buffalo', 'Rochester', 'Syracuse', 'Yonkers'],
    Pennsylvania: ['Allentown', 'Erie', 'Philadelphia', 'Pittsburgh', 'Scranton'],
    Massachusetts: ['Boston', 'Lowell', 'Quincy', 'Springfield', 'Worcester'],
  },
  Midwest: {
    Illinois: ['Aurora', 'Chicago', 'Joliet', 'Peoria', 'Rockford'],
    Ohio: ['Akron', 'Cincinnati', 'Cleveland', 'Columbus', 'Toledo'],
    Michigan: ['Ann Arbor', 'Detroit', 'Flint', 'Grand Rapids', 'Lansing'],
  },
  South: {
    Texas: ['Austin', 'Dallas', 'El Paso', 'Houston', 'San Antonio'],
    Florida: ['Jacksonville', 'Miami', 'Orlando', 'Tallahassee', 'Tampa'],
    Georgia: ['Athens', 'Atlanta', 'Augusta', 'Macon', 'Savannah'],
  },
  West: {
    California: ['Fresno', 'Los Angeles', 'Sacramento', 'San Diego', 'San Jose'],
    Washington: ['Everett', 'Seattle', 'Spokane', 'Tacoma', 'Vancouver'],
    Arizona: ['Chandler', 'Mesa', 'Phoenix', 'Scottsdale', 'Tucson'],
  },
} as const;

const FORMATS = ['Superstore', 'Market', 'Express'] as const;

export type Store = { name: string; state: string; region: string; format: string };

export const STORES: readonly Store[] = Object.entries(GEOGRAPHY).flatMap(([region, states]) =>
  Object.entries(states).flatMap(([state, cities]) =>
    (cities as readonly string[]).map((name, i) => ({ name, state, region, format: FORMATS[(i + state.length) % 3] as string })),
  ),
);

type DimensionDefinition = { label: string; plural: string; values: readonly string[]; synonyms: readonly string[] };

export const DIMENSIONS = {
  region: { label: 'Region', plural: 'regions', values: Object.keys(GEOGRAPHY), synonyms: ['region', 'area'] },
  state: {
    label: 'State',
    plural: 'states',
    values: Object.values(GEOGRAPHY).flatMap((states) => Object.keys(states)),
    synonyms: ['state'],
  },
  store: { label: 'Store', plural: 'stores', values: STORES.map((s) => s.name), synonyms: ['store', 'location', 'city', 'shop', 'branch'] },
  format: { label: 'Store format', plural: 'store formats', values: FORMATS, synonyms: ['format', 'store format', 'store type'] },
  department: {
    label: 'Department',
    plural: 'departments',
    values: [
      'Grocery',
      'Fresh Produce',
      'Household',
      'Health & Beauty',
      'Pharmacy',
      'Electronics',
      'Apparel',
      'Toys',
      'Home & Garden',
      'Sporting Goods',
    ],
    synonyms: ['department', 'category', 'product line', 'dept'],
  },
  channel: { label: 'Channel', plural: 'channels', values: ['In store', 'Pickup', 'Delivery'], synonyms: ['channel', 'sales channel'] },
  weekday: {
    label: 'Weekday',
    plural: 'weekdays',
    values: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    synonyms: ['weekday', 'day of week', 'day of the week'],
  },
} as const satisfies Record<string, DimensionDefinition>;

export type DimensionId = keyof typeof DIMENSIONS;
export const DIMENSION_IDS = Object.keys(DIMENSIONS) as [DimensionId, ...DimensionId[]];

export function dimension(id: DimensionId): DimensionDefinition {
  return DIMENSIONS[id];
}

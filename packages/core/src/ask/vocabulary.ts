import { DIMENSION_IDS, type DimensionId, dimension } from '../model.ts';
import type { Filter } from '../spec.ts';
import { editDistance, jaroWinkler } from './similarity.ts';

export type Member = { dimension: DimensionId; values: string[] };

/** Everyday words for values, on top of the values' own names. */
const ALIASES: Record<string, Member> = {
  online: { dimension: 'channel', values: ['Pickup', 'Delivery'] },
  ecommerce: { dimension: 'channel', values: ['Pickup', 'Delivery'] },
  'click and collect': { dimension: 'channel', values: ['Pickup'] },
  collection: { dimension: 'channel', values: ['Pickup'] },
  'home delivery': { dimension: 'channel', values: ['Delivery'] },
  deliveries: { dimension: 'channel', values: ['Delivery'] },
  delivered: { dimension: 'channel', values: ['Delivery'] },
  'in stores': { dimension: 'channel', values: ['In store'] },
  instore: { dimension: 'channel', values: ['In store'] },
  weekend: { dimension: 'weekday', values: ['Saturday', 'Sunday'] },
  weekends: { dimension: 'weekday', values: ['Saturday', 'Sunday'] },
  weekdays: { dimension: 'weekday', values: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] },
  produce: { dimension: 'department', values: ['Fresh Produce'] },
  fruit: { dimension: 'department', values: ['Fresh Produce'] },
  vegetables: { dimension: 'department', values: ['Fresh Produce'] },
  groceries: { dimension: 'department', values: ['Grocery'] },
  food: { dimension: 'department', values: ['Grocery', 'Fresh Produce'] },
  beauty: { dimension: 'department', values: ['Health & Beauty'] },
  cosmetics: { dimension: 'department', values: ['Health & Beauty'] },
  clothes: { dimension: 'department', values: ['Apparel'] },
  clothing: { dimension: 'department', values: ['Apparel'] },
  fashion: { dimension: 'department', values: ['Apparel'] },
  toy: { dimension: 'department', values: ['Toys'] },
  garden: { dimension: 'department', values: ['Home & Garden'] },
  gardening: { dimension: 'department', values: ['Home & Garden'] },
  sports: { dimension: 'department', values: ['Sporting Goods'] },
  'sports goods': { dimension: 'department', values: ['Sporting Goods'] },
  pharmacies: { dimension: 'department', values: ['Pharmacy'] },
  medicine: { dimension: 'department', values: ['Pharmacy'] },
  superstores: { dimension: 'format', values: ['Superstore'] },
  markets: { dimension: 'format', values: ['Market'] },
  midwestern: { dimension: 'region', values: ['Midwest'] },
  western: { dimension: 'region', values: ['West'] },
  southern: { dimension: 'region', values: ['South'] },
  northeastern: { dimension: 'region', values: ['Northeast'] },
  'north east': { dimension: 'region', values: ['Northeast'] },
  la: { dimension: 'store', values: ['Los Angeles'] },
};

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/'s\b/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9%\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NAMES = new Map<string, Member>([
  ...DIMENSION_IDS.flatMap((id) =>
    dimension(id).values.map((value): [string, Member] => [normalize(value), { dimension: id, values: [value] }]),
  ),
  ...Object.entries(ALIASES).map(([alias, member]): [string, Member] => [normalize(alias), member]),
]);

/** Longest first, so "New York" is found before "York". */
export const MEMBER_NAMES = [...NAMES.keys()].sort((a, b) => b.length - a.length);
export const memberNamed = (name: string) => NAMES.get(normalize(name));

/** Named values are kept and values after "except" are left out. Each dimension gives at most one filter of each kind. */
export function toFilters(
  kept: ReadonlyMap<DimensionId, ReadonlySet<string>>,
  removed: ReadonlyMap<DimensionId, ReadonlySet<string>>,
): Filter[] {
  return [
    ...[...kept].map(([id, values]) => ({ dimension: id, values: [...values] })),
    ...[...removed].map(([id, values]) => ({ dimension: id, values: dimension(id).values.filter((v) => !values.has(v)) })),
  ];
}

/** Below this, unrelated words start to match: "return" and "retail" score 0.86. */
const CLOSE_ENOUGH = 0.92;

/**
 * How likely it is that a word is a misspelling of a name, or 0 when it is not. Jaro-Winkler suits short words.
 * It is too strict on long words with a double letter, so those may also differ by one or two letters.
 */
function likeness(word: string, name: string): number {
  const similarity = jaroWinkler(word, name);
  if (similarity >= CLOSE_ENOUGH) return similarity;
  const allowed = word.length >= 9 ? 2 : word.length >= 6 ? 1 : 0;
  return allowed > 0 && editDistance(word, name) <= allowed ? similarity : 0;
}

/** Finds the value a person meant, allowing for a typo. Very short words must match exactly. */
export function closestMember(text: string, only?: DimensionId): Member | undefined {
  const wanted = normalize(text);
  const exact = NAMES.get(wanted);
  if (exact && (!only || exact.dimension === only)) return exact;
  if (wanted.length < 4) return undefined;
  let best: Member | undefined;
  let bestScore = 0;
  for (const [name, member] of NAMES) {
    if ((only && member.dimension !== only) || Math.abs(name.length - wanted.length) > 2) continue;
    const score = likeness(wanted, name);
    if (score > bestScore) {
      best = member;
      bestScore = score;
    }
  }
  return best;
}

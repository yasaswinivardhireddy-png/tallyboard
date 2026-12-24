import { DIMENSION_IDS, type DimensionId, dimension } from './model.ts';
import type { Filter, QuerySpec } from './spec.ts';

// Kept apart from the schemas in spec.ts, so that a page that only reads data doesn't download the validation library.

/** Merges filters on the same dimension, sorts values in dictionary order and drops filters that keep everything. */
export function canonicalFilters(filters: readonly Filter[]): Filter[] {
  const allowed = new Map<DimensionId, Set<string>>();
  for (const { dimension: id, values } of filters) {
    const before = allowed.get(id);
    allowed.set(id, new Set(before ? values.filter((v) => before.has(v)) : values));
  }
  return DIMENSION_IDS.flatMap((id) => {
    const kept = allowed.get(id);
    if (!kept || kept.size === dimension(id).values.length) return [];
    return [{ dimension: id, values: dimension(id).values.filter((v) => kept.has(v)) }];
  });
}

/** Two specs that mean the same thing become identical, so they share one cache entry and one request. */
export function canonicalSpec(spec: QuerySpec): QuerySpec {
  return {
    measures: [...new Set(spec.measures)],
    dimensions: [...new Set(spec.dimensions)],
    ...(spec.grain && { grain: spec.grain }),
    range: spec.range,
    filters: canonicalFilters(spec.filters),
    ...(spec.compare && { compare: spec.compare }),
    ...(spec.sort && { sort: spec.sort }),
    ...(spec.limit && { limit: spec.limit }),
  };
}

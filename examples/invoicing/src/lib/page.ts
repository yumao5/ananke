const MAX_LIMIT = 100;

/** The part of a list that a caller asked for: at most 100 rows, by default 50. */
export function page({ limit, offset }: { limit: number | null; offset: number | null }) {
  return {
    limit: Math.min(Math.max(limit ?? 50, 1), MAX_LIMIT),
    offset: Math.max(offset ?? 0, 0),
  };
}

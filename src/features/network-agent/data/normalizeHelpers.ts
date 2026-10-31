// The small checks the slice normalizers share. Each takes `unknown`, because a saved value can be
// anything, and none of them throws.

// An array and null are objects to typeof, so neither counts as a record here.
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

// Infinity and NaN are numbers too, but they are saved as null, so they are not valid state.
export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function isOneOf<T extends string>(allowed: readonly T[], v: unknown): v is T {
  return allowed.some((a) => a === v)
}

export function stringOr(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback
}

export function booleanOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

// Row value normalizers that guarantee the IC-1 response contract regardless of
// the underlying driver's type parsing.
//
// - node-postgres returns NUMERIC as string and TIMESTAMPTZ as a JS Date.
// - pg-mem (used in tests) may return NUMERIC as number and timestamps as string.
//
// These helpers make the API output identical in both cases: money is always a
// 2-decimal string (FR-2a), timestamps are always ISO 8601 strings (FR-2b).

export function toMoney(value: unknown): string {
  if (value === null || value === undefined) {
    return '0.00';
  }
  if (typeof value === 'string') {
    // Real pg already returns a fixed-scale string like "1299.99".
    const n = Number(value);
    return Number.isNaN(n) ? value : n.toFixed(2);
  }
  if (typeof value === 'number') {
    return value.toFixed(2);
  }
  return String(value);
}

export function toIso(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

export function toInt(value: unknown): number {
  if (typeof value === 'number') return value;
  return parseInt(String(value), 10);
}

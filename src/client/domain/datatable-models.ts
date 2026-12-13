/**
 * A single Data Table row. `id`/`createdAt`/`updatedAt` are system columns present
 * on every row (see the backend's `DataTableRow.ToDictionary()`); every other key
 * is a user-defined column, typed per the table's schema (managed in Studio).
 */
export interface DataTableRow {
  id: number;
  createdAt: string;
  updatedAt: string;
  [column: string]: unknown;
}

/** One condition of a Data Table search: `op` is one of `=`, `!=`, `contains`, `starts_with`, `>`, `>=`, `<`, `<=`, `between` (`value: [low, high]`), `is_empty`, `is_not_empty` (no `value`). */
export interface DataTableCondition {
  column: string;
  op: string;
  value?: unknown;
}

/** One page of a Data Table search: its rows, where it starts, and how many rows the search found in all. */
export interface DataTableRowsPage {
  rows: DataTableRow[];
  total: number;
  offset: number;
  hasMore: boolean;
}

export function parseDataTableRow(json: Record<string, unknown>): DataTableRow {
  const { id, createdAt, updatedAt, ...rest } = json;
  return {
    id: typeof id === 'number' ? id : Number(id),
    createdAt: String(createdAt ?? ''),
    updatedAt: String(updatedAt ?? ''),
    ...rest,
  };
}

/**
 * A Date column holds a day, written `2026-12-13` (no time, no time zone); a DateTime column holds an instant, written in UTC
 * `2026-12-13T15:00:00Z`. The server refuses anything else in them (an instant must say its time zone). These turn them into
 * dates and back: a day as midnight of that day where the app runs (it is shown as that day everywhere), an instant as the moment
 * it is (shown in the time zone of whoever looks).
 */
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The day a Date column holds, as a `Date` at midnight where the app runs; null when the value is not a day. */
export function readDataTableDay(value: unknown): Date | null {
  const match = typeof value === 'string' ? DAY.exec(value.trim()) : null;
  if (!match) return null;
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return day.getMonth() === Number(match[2]) - 1 ? day : null;
}

/** A day as a Date column takes it: `2026-12-13`, the day the `Date` falls on where the app runs. */
export function writeDataTableDay(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** The instant a DateTime column holds (or `createdAt`, `updatedAt`), as a `Date`; null when the value is not one. */
export function readDataTableInstant(value: unknown): Date | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/** An instant as a DateTime column takes it: in UTC, `2026-12-13T15:00:00.000Z`. */
export function writeDataTableInstant(instant: Date): string {
  return instant.toISOString();
}

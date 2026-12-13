import { describe, expect, it } from 'vitest';
import { readDataTableDay, readDataTableInstant, writeDataTableDay, writeDataTableInstant } from '../src/index.js';

describe('the days and instants of a Data Table', () => {
  it('reads a day as that day, and writes it back the same', () => {
    const day = readDataTableDay('2026-12-13')!;
    expect([day.getFullYear(), day.getMonth(), day.getDate()]).toEqual([2026, 11, 13]);
    expect(writeDataTableDay(day)).toBe('2026-12-13');
  });

  it('refuses what is not a day', () => {
    expect(readDataTableDay('13/12/2026')).toBeNull();
    expect(readDataTableDay('2026-02-30')).toBeNull();
    expect(readDataTableDay(null)).toBeNull();
  });

  it('reads an instant as the moment it is, and writes it in UTC', () => {
    const instant = readDataTableInstant('2026-12-13T16:30:00+01:00')!;
    expect(writeDataTableInstant(instant)).toBe('2026-12-13T15:30:00.000Z');
    expect(readDataTableInstant('soon')).toBeNull();
  });
});

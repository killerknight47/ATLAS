/**
 * Minimal 5-field cron matcher (minute hour day-of-month month day-of-week).
 * Supports: * , lists (a,b,c), ranges (a-b), steps (*​/n and a-b/n).
 * Day semantics follow Vixie cron: when BOTH day-of-month and day-of-week are
 * restricted, a date matches if EITHER matches; otherwise all fields must match.
 */

const FIELD_BOUNDS = [
  { min: 0, max: 59 }, // minute
  { min: 0, max: 23 }, // hour
  { min: 1, max: 31 }, // day of month
  { min: 1, max: 12 }, // month
  { min: 0, max: 7 },  // day of week (0 and 7 = Sunday)
];

function parseField(field: string, min: number, max: number): Set<number> | null {
  const values = new Set<number>();
  if (field === '*') return values; // empty set = unrestricted
  for (const part of field.split(',')) {
    const stepMatch = part.match(/^(.+)\/(\d+)$/);
    const rangePart = stepMatch ? stepMatch[1] : part;
    const step = stepMatch ? parseInt(stepMatch[2], 10) : 1;
    if (!Number.isInteger(step) || step < 1) return null;

    let lo: number, hi: number;
    if (rangePart === '*') {
      lo = min;
      hi = max;
    } else {
      const rangeMatch = rangePart.match(/^(\d+)-(\d+)$/);
      if (rangeMatch) {
        lo = parseInt(rangeMatch[1], 10);
        hi = parseInt(rangeMatch[2], 10);
      } else if (/^\d+$/.test(rangePart)) {
        lo = hi = parseInt(rangePart, 10);
      } else {
        return null;
      }
    }
    if (lo < min || hi > max || lo > hi) return null;
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values.size > 0 ? values : null;
}

interface ParsedCron {
  minute: Set<number>;
  hour: Set<number>;
  dom: Set<number>;
  month: Set<number>;
  dow: Set<number>;
}

export function parseCron(expr: string): ParsedCron | null {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const parsed = fields.map((f, i) => parseField(f, FIELD_BOUNDS[i].min, FIELD_BOUNDS[i].max));
  if (parsed.some((p) => p === null)) return null;
  const [minute, hour, dom, month, dow] = parsed as Set<number>[];
  dow.delete(7);
  if (fields[4].includes('7')) dow.add(0); // 7 is an alias for Sunday
  return { minute, hour, dom, month, dow };
}

export function isValidCron(expr: string): boolean {
  return parseCron(expr) !== null;
}

function matches(parsed: ParsedCron, d: Date): boolean {
  const { minute, hour, dom, month, dow } = parsed;
  if (minute.size && !minute.has(d.getMinutes())) return false;
  if (hour.size && !hour.has(d.getHours())) return false;
  if (month.size && !month.has(d.getMonth() + 1)) return false;
  const domRestricted = dom.size > 0;
  const dowRestricted = dow.size > 0;
  if (domRestricted && dowRestricted) {
    return dom.has(d.getDate()) || dow.has(d.getDay());
  }
  if (domRestricted && !dom.has(d.getDate())) return false;
  if (dowRestricted && !dow.has(d.getDay())) return false;
  return true;
}

/** Next matching minute strictly after fromMs. Scans up to 366 days ahead. */
export function nextRunAt(expr: string, fromMs: number): number | null {
  const parsed = parseCron(expr);
  if (!parsed) return null;
  // Start at the top of the next minute.
  let cursor = Math.floor(fromMs / 60000) * 60000 + 60000;
  const limit = cursor + 366 * 24 * 60 * 60000;
  while (cursor < limit) {
    if (matches(parsed, new Date(cursor))) return cursor;
    cursor += 60000;
  }
  return null;
}

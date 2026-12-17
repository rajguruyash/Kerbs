// Date maths done in code, never by the model. All customer-facing times are shown in India Standard Time.
const IST = 'Asia/Kolkata';
const HOUR = 3_600_000;
const asDate = (d: string | Date | undefined): Date | undefined => (d === undefined ? undefined : d instanceof Date ? d : new Date(d));

export function hoursBetween(from: string | Date | undefined, to: Date): number | undefined {
  const f = asDate(from);
  return f ? (to.getTime() - f.getTime()) / HOUR : undefined;
}
export const daysBetween = (from: string | Date | undefined, to: Date) => { const h = hoursBetween(from, to); return h === undefined ? undefined : h / 24; };
export const minutesBetween = (from: string | Date | undefined, to: Date) => { const h = hoursBetween(from, to); return h === undefined ? undefined : h * 60; };

const istParts = (d: Date) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: IST, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return { weekday: get('weekday'), day: get('day'), month: get('month'), year: get('year'), hour: get('hour'), minute: get('minute') };
};

export function fmtDate(d: string | Date): string {
  const p = istParts(asDate(d)!);
  return `${p.day} ${p.month} ${p.year}`;
}
export function fmtDateTime(d: string | Date): string {
  const p = istParts(asDate(d)!);
  return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute} IST`;
}
export function fmtDay(d: string | Date): string {
  const p = istParts(asDate(d)!);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** Working days are Monday to Friday in India Standard Time. Public holidays are not modelled. */
export function isWorkingDay(d: Date): boolean {
  const wd = istParts(d).weekday;
  return wd !== 'Sat' && wd !== 'Sun';
}

export function addWorkingDays(from: string | Date, n: number): Date {
  const d = new Date(asDate(from)!.getTime());
  let left = n;
  while (left > 0) {
    d.setTime(d.getTime() + 24 * HOUR);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

export function workingDaysBetween(from: string | Date | undefined, to: Date): number | undefined {
  const f = asDate(from);
  if (!f) return undefined;
  let n = 0;
  const d = new Date(f.getTime());
  while (d.getTime() + 24 * HOUR <= to.getTime()) {
    d.setTime(d.getTime() + 24 * HOUR);
    if (isWorkingDay(d)) n++;
  }
  return n;
}

export function addHours(from: string | Date, h: number): Date {
  return new Date(asDate(from)!.getTime() + h * HOUR);
}

const inrWhole = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inrPaise = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** ₹7,999 for whole rupees, ₹799.90 when there are paise. */
export const inr = (n: number): string => `₹${Number.isInteger(n) ? inrWhole.format(n) : inrPaise.format(n)}`;

export const ago = (iso: string | Date | undefined, now: Date): string => {
  const h = hoursBetween(iso, now);
  if (h === undefined) return 'unknown';
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'} ago`;
  if (h < 1) return unit(Math.max(1, Math.round(h * 60)), 'minute');
  if (h < 48) return unit(Math.round(h), 'hour');
  return unit(Math.round(h / 24), 'day');
};

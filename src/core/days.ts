// Calendar days. A day starts and ends at different moments in Auckland and in California, so
// "due today" and streaks go by the clock of the person the card is for.

const DAY = 86_400_000;
const formats = new Map<string | undefined, Intl.DateTimeFormat>();

/** What day it is somewhere, like "2026-12-22". Without a zone: where Crew runs. */
export function dayIn(at: Date | number, zone?: string): string {
  let format = formats.get(zone);
  if (!format) {
    // Canadian English writes dates as year-month-day.
    format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
    formats.set(zone, format);
  }
  return format.format(at);
}

/** Days since 1970, for counting. Also reads "2026-12-9", as Crew 1.0 saved it. */
export function dayNumber(day: string): number {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  return Date.UTC(year, month - 1, date) / DAY;
}

export function isWeekend(day: number): boolean {
  const weekday = new Date(day * DAY).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** "Friday" or "Dec 24". */
export function nameDay(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(dayNumber(day) * DAY).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
